"use client";
import { Suspense, useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { LifeBuoy, Plus, ArrowLeft, Loader2, Star, MessageSquare } from 'lucide-react';
import { apiChamados, SeloStatus, SeloTipo, Conversa, Compositor, dataHora } from '@/components/chamados/shared';
import { TIPO_LABEL, type TipoChamado } from '@/lib/chamadosRegras';

type Resumo = { id: number; assunto: string; tipo: string; status: string; updated_at: string; created_at: string; nota_satisfacao: number | null; nao_lido_cliente: boolean; solucao: string | null; fechado_em: string | null };

function Ajuda() {
  const params = useSearchParams();
  const router = useRouter();
  const aberto = Number(params.get('chamado')) || null;
  const [lista, setLista] = useState<Resumo[] | null>(null);
  const [novo, setNovo] = useState(params.get('novo') === '1');
  const [erro, setErro] = useState('');

  const carregar = useCallback(async () => {
    try { setLista((await apiChamados('/api/chamados')).chamados); }
    catch (e: any) { setErro(e.message); setLista([]); }
  }, []);
  useEffect(() => { carregar(); }, [carregar]);

  const abrir = (id: number | null) => router.push(id ? `/ajuda?chamado=${id}` : '/ajuda');

  if (aberto) return <Detalhe id={aberto} voltar={() => { abrir(null); carregar(); }} />;

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="flex items-end justify-between gap-4 flex-wrap">
        <div>
          <p className="text-[10px] font-black uppercase tracking-[0.25em] text-[#22C55E] flex items-center gap-1.5"><LifeBuoy size={12}/> Central de ajuda</p>
          <h1 className="text-2xl md:text-3xl font-black uppercase italic tracking-tight text-white">Meus chamados</h1>
          <p className="text-slate-400 text-sm mt-1">Dúvida, erro ou pedido? Abra um chamado e acompanhe a resposta por aqui.</p>
        </div>
        {!novo && <button onClick={() => setNovo(true)} className="bg-[#22C55E] text-[#0B1120] px-5 py-3 rounded-2xl text-xs font-black uppercase tracking-widest flex items-center gap-2"><Plus size={14}/> Abrir chamado</button>}
      </div>

      {novo && <NovoChamado cancelar={() => setNovo(false)} criado={id => { setNovo(false); abrir(id); }} />}
      {erro && <p className="text-red-300 text-sm">{erro}</p>}

      {lista === null ? <Loader2 className="animate-spin text-slate-500 mx-auto" /> : lista.length === 0 && !novo ? (
        <div className="bg-[#1E293B]/50 border border-white/[0.08] rounded-[22px] p-10 text-center">
          <MessageSquare className="mx-auto text-slate-600 mb-3" />
          <p className="text-white font-black uppercase text-sm">Nenhum chamado ainda</p>
          <p className="text-slate-500 text-sm mt-1">Quando precisar de ajuda, é só abrir um.</p>
        </div>
      ) : (
        <div className="space-y-2">
          {lista.map(c => (
            <button key={c.id} onClick={() => abrir(c.id)} className="w-full text-left bg-[#1E293B]/50 hover:bg-[#1E293B] border border-white/[0.08] rounded-2xl p-4 flex items-center gap-4 transition-colors">
              <span className="text-slate-500 text-xs font-black w-12">#{c.id}</span>
              <div className="flex-1 min-w-0">
                <p className="text-white font-bold text-sm truncate flex items-center gap-2">{c.nao_lido_cliente && <span className="w-2 h-2 rounded-full bg-[#22C55E] shrink-0" title="Resposta nova"/>}{c.assunto}</p>
                <p className="mt-0.5"><SeloTipo tipo={c.tipo}/> <span className="text-[10px] text-slate-600">· atualizado {dataHora(c.updated_at)}</span></p>
              </div>
              <SeloStatus status={c.status}/>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function NovoChamado({ cancelar, criado }: { cancelar: () => void; criado: (id: number) => void }) {
  const [tipo, setTipo] = useState<TipoChamado>('duvida');
  const [assunto, setAssunto] = useState('');
  const tela = typeof document !== 'undefined' ? (document.referrer || '') : '';
  return (
    <div className="bg-[#1E293B]/50 border border-white/[0.08] rounded-[22px] p-5 space-y-4">
      <div className="flex flex-wrap gap-2">
        {(Object.keys(TIPO_LABEL) as TipoChamado[]).map(t => (
          <button key={t} onClick={() => setTipo(t)} className={`px-3 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest border transition-colors ${tipo === t ? 'bg-[#22C55E] text-[#0B1120] border-[#22C55E]' : 'border-white/10 text-slate-400 hover:text-white'}`}>{TIPO_LABEL[t]}</button>
        ))}
      </div>
      <div>
        <label className="text-[9px] font-black uppercase tracking-widest text-slate-500">Assunto</label>
        <input value={assunto} onChange={e => setAssunto(e.target.value)} maxLength={160} placeholder="Ex.: não consigo emitir o contrato do cliente X"
          className="w-full mt-1 bg-[#0F172A] border border-white/10 rounded-xl px-4 py-3 text-sm text-white outline-none focus:border-[#22C55E]/50"/>
      </div>
      <div>
        <label className="text-[9px] font-black uppercase tracking-widest text-slate-500">Descreva o que aconteceu</label>
        <div className="mt-1">
          <Compositor placeholder="O que você tentou fazer, em qual tela, e o que apareceu. Um print ajuda muito."
            onEnviar={async (texto, anexos) => {
              if (!assunto.trim()) throw new Error('Preencha o assunto.');
              const r = await apiChamados('/api/chamados', { method: 'POST', body: JSON.stringify({ tipo, assunto, texto, anexos, tela, navegador: navigator.userAgent }) });
              criado(r.id);
            }}
            extra={<button type="button" onClick={cancelar} className="text-slate-500 hover:text-white text-[10px] font-black uppercase tracking-widest">Cancelar</button>}/>
        </div>
      </div>
    </div>
  );
}

function Detalhe({ id, voltar }: { id: number; voltar: () => void }) {
  const [dados, setDados] = useState<{ chamado: Resumo; mensagens: any[] } | null>(null);
  const [erro, setErro] = useState('');
  const carregar = useCallback(async () => {
    try { setDados(await apiChamados(`/api/chamados?id=${id}`)); } catch (e: any) { setErro(e.message); }
  }, [id]);
  useEffect(() => { carregar(); }, [carregar]);

  const avaliar = async (nota: number) => {
    await apiChamados('/api/chamados', { method: 'PATCH', body: JSON.stringify({ id, acao: 'avaliar', nota }) });
    carregar();
  };

  if (erro) return <div className="max-w-3xl mx-auto"><button onClick={voltar} className="text-slate-400 text-xs font-black uppercase tracking-widest flex items-center gap-1.5 mb-4"><ArrowLeft size={13}/> Voltar</button><p className="text-red-300">{erro}</p></div>;
  if (!dados) return <Loader2 className="animate-spin text-slate-500 mx-auto mt-10" />;
  const c = dados.chamado;
  const encerrado = c.status === 'resolvido' || c.status === 'fechado';
  const expirado = c.status === 'fechado' && c.fechado_em && Date.now() - new Date(c.fechado_em).getTime() > 7 * 86400000;

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      <button onClick={voltar} className="text-slate-400 hover:text-white text-[10px] font-black uppercase tracking-widest flex items-center gap-1.5"><ArrowLeft size={13}/> Meus chamados</button>
      <div className="bg-[#1E293B]/50 border border-white/[0.08] rounded-[22px] p-5">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">Chamado #{c.id} · <SeloTipo tipo={c.tipo}/></p>
            <h1 className="text-xl font-black italic uppercase tracking-tight text-white mt-1">{c.assunto}</h1>
            <p className="text-xs text-slate-500 mt-1">Aberto em {dataHora(c.created_at)}</p>
          </div>
          <SeloStatus status={c.status}/>
        </div>
      </div>

      <Conversa mensagens={dados.mensagens} lado="cliente"/>

      {encerrado && (
        <div className="bg-[#22C55E]/5 border border-[#22C55E]/20 rounded-2xl p-4 flex items-center gap-3 flex-wrap">
          <p className="text-sm text-slate-200 flex-1 min-w-[200px]">{c.nota_satisfacao ? 'Obrigado pela avaliação!' : 'Como foi o atendimento?'}</p>
          <div className="flex gap-1">
            {[1, 2, 3, 4, 5].map(n => (
              <button key={n} onClick={() => avaliar(n)} title={`${n}`}>
                <Star size={22} className={(c.nota_satisfacao || 0) >= n ? 'fill-[#22C55E] text-[#22C55E]' : 'text-slate-600 hover:text-[#22C55E]'}/>
              </button>
            ))}
          </div>
        </div>
      )}

      {expirado ? (
        <p className="text-sm text-slate-400 text-center">Este chamado foi fechado há mais de 7 dias. Se precisar, <a href="/ajuda?novo=1" className="text-[#22C55E] underline">abra um novo</a>.</p>
      ) : (
        <Compositor placeholder={encerrado ? 'Ainda precisa de ajuda? Responda aqui e o chamado é reaberto.' : 'Escreva sua resposta...'}
          onEnviar={async (texto, anexos) => {
            await apiChamados('/api/chamados', { method: 'PATCH', body: JSON.stringify({ id, acao: 'responder', texto, anexos }) });
            await carregar();
          }}/>
      )}
    </div>
  );
}

export default function Page() {
  return <Suspense fallback={null}><Ajuda/></Suspense>;
}
