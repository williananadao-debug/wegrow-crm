"use client";
import { useEffect, useState } from 'react';
import { Loader2, FileText, FileSignature, ExternalLink, CreditCard } from 'lucide-react';

type Cobranca = { id: number; tipo: string; valor: number; vencimento: string | null; pago_em: string | null; status: string; forma: string | null; invoice_url: string | null; nf_url: string | null };
type Conta = {
  plano: { mensalidade: number; dia: number; forma: string; automatica: boolean } | null;
  cartao?: { final: string | null; proxima: string | null } | null;
  cobrancas: Cobranca[];
  contrato: { status: string; assinarUrl: string | null; pdfUrl: string | null; data: string } | null;
};

const PAGOS = ['RECEIVED', 'CONFIRMED', 'RECEIVED_IN_CASH'];
const moeda = (v: number) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dataBR = (d: string | null) => (d ? d.slice(0, 10).split('-').reverse().join('/') : '—');
const FORMA: Record<string, string> = { BOLETO: 'boleto', PIX: 'Pix', CREDIT_CARD: 'cartão de crédito', UNDEFINED: 'boleto, Pix ou cartão' };

// "Minha conta" do app: mensalidade, faturas (pagar/2ª via/NF) e contrato.
export default function ContaApp({ cor }: { cor: string }) {
  const [c, setC] = useState<Conta | null>(null);
  const [erro, setErro] = useState('');
  const [trocando, setTrocando] = useState(false);
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string; pagarUrl?: string | null } | null>(null);
  const carregar = () => fetch('/api/rastreio/app/conta', { cache: 'no-store' }).then(async r => {
    const j = await r.json().catch(() => ({}));
    if (!r.ok) setErro(j.error || 'Não deu para carregar.'); else setC(j);
  }).catch(() => setErro('Sem conexão.'));
  useEffect(() => { void carregar(); }, []);
  // Cartão automático: troca a forma no Asaas e mostra o botão para cadastrar o cartão na fatura aberta
  // (abrir a página sozinho depois do await é bloqueado pelo Safari, então o toque final é do cliente).
  const trocarForma = async (acao: 'cartao' | 'escolher') => {
    setTrocando(true); setAviso(null);
    try {
      const r = await fetch('/api/rastreio/app/conta', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ acao }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Não deu para trocar agora.');
      setAviso(acao === 'cartao'
        ? { ok: true, texto: j.pagarUrl ? 'Pronto! Agora toque abaixo e cadastre o cartão ao pagar esta fatura. Nos próximos meses a cobrança é automática.' : 'Pronto! Na próxima fatura, cadastre o cartão ao pagar. Depois disso a cobrança é automática.', pagarUrl: j.pagarUrl }
        : { ok: true, texto: 'Pronto! A cada mês você escolhe pagar com Pix, boleto ou cartão.' });
      await carregar();
    } catch (e) { setAviso({ ok: false, texto: (e as Error).message }); }
    finally { setTrocando(false); }
  };

  if (erro) return <p className="text-center text-sm text-slate-400 py-10">{erro}</p>;
  if (!c) return <Loader2 size={20} className="animate-spin text-slate-500 mx-auto mt-10" />;
  const abertas = c.cobrancas.filter(x => ['PENDING', 'OVERDUE'].includes(x.status));
  const outras = c.cobrancas.filter(x => !['PENDING', 'OVERDUE'].includes(x.status));

  return (
    <div className="space-y-3">
      {c.plano && (
        <section className="bg-[#0F172A] border border-white/10 rounded-2xl p-4">
          <p className="text-[11px] font-black uppercase tracking-widest text-slate-400">Meu plano</p>
          <p className="text-2xl font-black mt-1">{moeda(c.plano.mensalidade)}<span className="text-sm text-slate-400 font-bold">/mês</span></p>
          <p className="text-sm text-slate-400">Vence todo dia {c.plano.dia} · {FORMA[c.plano.forma] || FORMA.UNDEFINED}{c.plano.forma === 'CREDIT_CARD' && c.plano.automatica ? ' (cobrado automaticamente no cartão)' : ''}</p>
          {c.plano.automatica && c.plano.forma === 'CREDIT_CARD' && (
            <div className="mt-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-3 text-sm text-emerald-200 flex items-start gap-2">
              <CreditCard size={16} className="mt-0.5 shrink-0" />
              <span>{c.cartao?.final ? <>Cobrança automática no cartão final <b>{c.cartao.final}</b>.</> : 'Cobrança automática no cartão de crédito: o cartão é cadastrado ao pagar a primeira fatura.'}
                {c.cartao?.proxima && <> Próxima cobrança: <b>{dataBR(c.cartao.proxima)}</b>.</>} Você não precisa fazer nada.</span>
            </div>
          )}
          {c.plano.automatica && (c.plano.forma === 'CREDIT_CARD' ? (
            <button onClick={() => trocarForma('escolher')} disabled={trocando || c.plano.mensalidade < 10}
              className="mt-3 w-full min-h-11 rounded-xl border border-white/15 bg-white/5 text-xs font-black uppercase text-slate-200 inline-flex items-center justify-center gap-2 disabled:opacity-40">
              {trocando && <Loader2 size={14} className="animate-spin" />} Voltar para Pix ou boleto
            </button>
          ) : (
            <>
              <button onClick={() => trocarForma('cartao')} disabled={trocando}
                className="mt-3 w-full min-h-12 rounded-xl font-black uppercase text-sm text-[#0B1120] inline-flex items-center justify-center gap-2 disabled:opacity-50" style={{ background: cor }}>
                {trocando ? <Loader2 size={15} className="animate-spin" /> : <CreditCard size={16} />} Pagar sempre no cartão (automático)
              </button>
              <p className="text-[11px] text-slate-500 mt-1.5">Você cadastra o cartão de crédito uma vez, na página segura do Asaas, e a mensalidade é cobrada sozinha todo mês. Cartão de débito não tem cobrança automática.</p>
            </>
          ))}
          {aviso && (
            <div className={`mt-3 rounded-xl p-3 text-sm ${aviso.ok ? 'bg-emerald-500/10 text-emerald-200' : 'bg-red-500/10 text-red-200'}`} role="status">
              {aviso.texto}
              {aviso.pagarUrl && (
                <a href={aviso.pagarUrl} target="_blank" rel="noreferrer" className="mt-2 min-h-11 rounded-xl font-black uppercase text-xs text-[#0B1120] flex items-center justify-center gap-2" style={{ background: cor }}>
                  <CreditCard size={14} /> Cadastrar cartão e pagar <ExternalLink size={13} />
                </a>
              )}
            </div>
          )}
        </section>
      )}

      {c.contrato && (
        <section className={`rounded-2xl border p-4 ${c.contrato.status === 'enviado' ? 'border-amber-500/40 bg-amber-500/10' : 'border-white/10 bg-[#0F172A]'}`}>
          <p className="text-[11px] font-black uppercase tracking-widest text-slate-400 flex items-center gap-2"><FileSignature size={13} /> Contrato</p>
          {c.contrato.status === 'enviado' ? (
            <>
              <p className="text-sm text-amber-100 mt-1">Seu contrato está esperando a sua assinatura.</p>
              {c.contrato.assinarUrl && <a href={c.contrato.assinarUrl} target="_blank" rel="noreferrer" className="mt-3 min-h-12 rounded-xl font-black uppercase text-sm text-[#0B1120] flex items-center justify-center" style={{ background: cor }}>Assinar pelo celular</a>}
            </>
          ) : (
            <>
              <p className="text-sm text-slate-300 mt-1">Assinado em {dataBR(c.contrato.data)}.</p>
              {c.contrato.pdfUrl && <a href={c.contrato.pdfUrl} target="_blank" rel="noreferrer" className="mt-3 min-h-11 rounded-xl border border-white/15 bg-white/5 text-sm font-bold flex items-center justify-center gap-2"><FileText size={16} /> Ver contrato</a>}
            </>
          )}
        </section>
      )}

      <section aria-label="Faturas em aberto" className="space-y-2">
        <p className="text-[11px] font-black uppercase tracking-widest text-slate-400 px-1">Em aberto</p>
        {abertas.length === 0 ? <p className="text-sm text-slate-400 px-1">{c.cobrancas.length ? 'Nada em aberto. Tudo em dia!' : 'Nenhuma fatura ainda. Quando a sua mensalidade for gerada, ela aparece aqui para pagar com Pix, boleto ou cartão.'}</p> : abertas.map(x => (
          <article key={x.id} className={`rounded-2xl border p-4 ${x.status === 'OVERDUE' ? 'border-red-500/40 bg-red-500/10' : 'border-white/10 bg-[#0F172A]'}`}>
            <div className="flex justify-between gap-2">
              <div>
                <p className="font-black">{x.tipo}</p>
                <p className={`text-xs ${x.status === 'OVERDUE' ? 'text-red-300' : 'text-slate-400'}`}>{x.status === 'OVERDUE' ? 'Venceu em' : 'Vence em'} {dataBR(x.vencimento)}</p>
              </div>
              <p className="font-black text-lg">{moeda(x.valor)}</p>
            </div>
            {x.invoice_url && (
              <a href={x.invoice_url} target="_blank" rel="noreferrer" className="mt-3 min-h-12 rounded-xl font-black uppercase text-sm text-[#0B1120] flex items-center justify-center gap-2" style={{ background: cor }}>
                Pagar (Pix, boleto ou cartão) <ExternalLink size={14} />
              </a>
            )}
          </article>
        ))}
      </section>

      {outras.length > 0 && (
        <section aria-label="Histórico" className="bg-[#0F172A] border border-white/10 rounded-2xl p-4">
          <p className="text-[11px] font-black uppercase tracking-widest text-slate-400 mb-2">Histórico</p>
          <ul className="divide-y divide-white/5 text-sm">
            {outras.map(x => (
              <li key={x.id} className="py-2.5 flex items-center gap-3">
                <div className="flex-1 min-w-0">
                  <p className="font-bold truncate">{x.tipo}</p>
                  <p className="text-xs text-slate-400">{PAGOS.includes(x.status) ? `Paga em ${dataBR(x.pago_em)}` : x.status === 'REFUNDED' ? 'Estornada' : x.status}</p>
                </div>
                <span className="font-bold">{moeda(x.valor)}</span>
                {x.invoice_url && <a href={x.invoice_url} target="_blank" rel="noreferrer" aria-label="Comprovante" className="w-9 h-9 rounded-lg bg-white/5 flex items-center justify-center text-slate-300"><ExternalLink size={14} /></a>}
                {x.nf_url && <a href={x.nf_url} target="_blank" rel="noreferrer" aria-label="Nota fiscal" className="w-9 h-9 rounded-lg bg-white/5 flex items-center justify-center text-sky-300"><FileText size={14} /></a>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
