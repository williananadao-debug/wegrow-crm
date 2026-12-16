"use client";
import { useCallback, useEffect, useState } from 'react';
import { Loader2, ShieldCheck, KeyRound } from 'lucide-react';
import { supabase } from '@/lib/supabase';

// Verificação em duas etapas do God Mode: o console (e as rotas /api/admin, que exigem
// sessão "aal2") só abre depois do código de 6 dígitos do app autenticador.
// 1º acesso: mostra o QR pra cadastrar no Google Authenticator / Microsoft Authenticator / Authy.
type Etapa = 'carregando' | 'ok' | 'cadastrar' | 'verificar';

export default function MfaGate({ children }: { children: React.ReactNode }) {
  const [etapa, setEtapa] = useState<Etapa>('carregando');
  const [factorId, setFactorId] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [segredo, setSegredo] = useState<string | null>(null);
  const [codigo, setCodigo] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const avaliar = useCallback(async () => {
    setErro(null);
    const { data: nivel, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (error) { setErro(error.message); setEtapa('verificar'); return; }
    if (nivel.currentLevel === 'aal2') { setEtapa('ok'); return; }
    const { data: fatores } = await supabase.auth.mfa.listFactors();
    const totp = fatores?.totp?.find(f => f.status === 'verified');
    if (totp) { setFactorId(totp.id); setEtapa('verificar'); return; }
    // Sem fator verificado: limpa cadastros que ficaram pela metade e começa um novo.
    for (const f of fatores?.all || []) if (f.status !== 'verified') await supabase.auth.mfa.unenroll({ factorId: f.id });
    const { data: novo, error: e2 } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: `God Mode ${Date.now()}` });
    if (e2 || !novo) { setErro(e2?.message || 'Não foi possível iniciar o cadastro.'); setEtapa('cadastrar'); return; }
    setFactorId(novo.id); setQr(novo.totp.qr_code); setSegredo(novo.totp.secret); setEtapa('cadastrar');
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    avaliar();
  }, [avaliar]);

  const confirmar = async () => {
    if (!factorId || codigo.length !== 6) return;
    setEnviando(true); setErro(null);
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: codigo });
    setEnviando(false);
    if (error) { setErro('Código inválido ou expirado. Confira a hora do celular e tente o código novo.'); setCodigo(''); return; }
    setEtapa('ok');
  };

  if (etapa === 'ok') return <>{children}</>;
  if (etapa === 'carregando') return <div className="flex justify-center py-24"><Loader2 className="animate-spin text-slate-500" /></div>;

  return (
    <div className="max-w-md mx-auto py-16 text-white">
      <div className="bg-white/5 border border-white/10 rounded-2xl p-6 space-y-5">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#22C55E]/15 flex items-center justify-center">
            {etapa === 'cadastrar' ? <ShieldCheck className="text-[#22C55E]" size={20} /> : <KeyRound className="text-[#22C55E]" size={20} />}
          </div>
          <div>
            <p className="font-semibold">{etapa === 'cadastrar' ? 'Ative a verificação em duas etapas' : 'Verificação em duas etapas'}</p>
            <p className="text-xs text-slate-400">O God Mode dá acesso a todas as empresas — por isso pede um código além da senha.</p>
          </div>
        </div>

        {etapa === 'cadastrar' && (
          <div className="space-y-3 text-sm text-slate-300">
            <p>1. Instale no celular o <b>Google Authenticator</b> (ou Microsoft Authenticator / Authy).</p>
            <p>2. No app, toque em <b>+</b> → <b>Ler QR code</b> e aponte pra este código:</p>
            {qr && <div className="bg-white rounded-xl p-3 w-fit mx-auto"><img src={qr} alt="QR code do autenticador" className="w-44 h-44" /></div>}
            {segredo && <p className="text-[11px] text-slate-500 text-center">Sem câmera? Digite a chave: <span className="font-mono text-slate-300 break-all">{segredo}</span></p>}
            <p>3. Digite abaixo o código de 6 dígitos que aparecer no app.</p>
          </div>
        )}
        {etapa === 'verificar' && <p className="text-sm text-slate-300">Abra o app autenticador e digite o código de 6 dígitos da <b>WeGrow</b>.</p>}

        <input
          value={codigo} onChange={e => setCodigo(e.target.value.replace(/\D/g, '').slice(0, 6))}
          onKeyDown={e => { if (e.key === 'Enter') confirmar(); }}
          inputMode="numeric" autoComplete="one-time-code" autoFocus placeholder="000000"
          className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-center text-2xl tracking-[0.5em] font-mono text-white outline-none focus:border-[#22C55E]"
        />
        {erro && <p className="text-sm text-red-400">{erro}</p>}
        <button onClick={confirmar} disabled={enviando || codigo.length !== 6 || !factorId}
          className="w-full bg-[#22C55E] hover:bg-[#16A34A] disabled:opacity-40 text-[#0B1120] py-3 rounded-xl text-sm font-semibold flex items-center justify-center gap-2">
          {enviando && <Loader2 size={15} className="animate-spin" />} {etapa === 'cadastrar' ? 'Ativar e entrar' : 'Entrar'}
        </button>
        <p className="text-[11px] text-slate-500 text-center">Perdeu o celular? Peça pro suporte técnico remover o fator no Supabase (Authentication → Users).</p>
      </div>
    </div>
  );
}
