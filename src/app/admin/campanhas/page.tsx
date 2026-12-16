"use client";
import { useState, useEffect, useMemo, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/contexts/AuthContext';
import {
  ShieldAlert, Loader2, Plus, Megaphone, ArrowLeft, Sparkles, CheckCircle2, Send, X, Trash2,
  Mail, Instagram, Phone, Globe, AlertTriangle, Copy, ThumbsUp, ThumbsDown, MessageSquare, Users,
} from 'lucide-react';

const ADMIN_EMAILS = (process.env.NEXT_PUBLIC_ADMIN_EMAILS || '').split(',').map(e => e.trim());

type Campanha = { id: string; nome: string; produto: string | null; pitch: string | null; assinatura: string | null; status: string; limite_diario: number; dias_lembrete: number[]; created_at: string };
type Contato = {
  id: string; campanha_id: string; prospect_id: string | null; empresa: string; cidade: string | null; segmento: string | null;
  contexto: string | null; site: string | null; email: string | null; instagram: string | null; telefone: string | null; fit: number | null;
  status: string; etapa: number; email_assunto: string | null; email_corpo: string | null; lembretes: string[]; instagram_msg: string | null;
  roteiro_ligacao: string | null; instagram_enviado_em: string | null; ultimo_envio_em: string | null; proximo_envio_em: string | null; erro: string | null;
};
type ProspectMin = { id: string; nome: string; cidade: string | null; segmento: string | null; status: string; contato: string | null };

const STATUS_CT: Record<string, { label: string; cor: string }> = {
  novo:          { label: 'Sem mensagem', cor: 'text-slate-400 bg-white/5 border-white/10' },
  pronto:        { label: 'Pra aprovar',  cor: 'text-blue-400 bg-blue-500/10 border-blue-500/30' },
  aprovado:      { label: 'Na fila',      cor: 'text-amber-400 bg-amber-500/10 border-amber-500/30' },
  enviado:       { label: 'Enviado',      cor: 'text-sky-400 bg-sky-500/10 border-sky-500/30' },
  respondeu:     { label: 'Respondeu',    cor: 'text-violet-400 bg-violet-500/10 border-violet-500/30' },
  interessado:   { label: 'Interessado',  cor: 'text-[#22C55E] bg-[#22C55E]/10 border-[#22C55E]/30' },
  sem_interesse: { label: 'Sem interesse', cor: 'text-slate-500 bg-white/5 border-white/10' },
  descadastrou:  { label: 'Saiu da lista', cor: 'text-slate-500 bg-white/5 border-white/10' },
  erro:          { label: 'Erro',         cor: 'text-red-400 bg-red-500/10 border-red-500/30' },
};
const STATUS_CAMP: Record<string, string> = { rascunho: 'Rascunho', ativa: 'Ativa', pausada: 'Pausada', encerrada: 'Encerrada' };
const corCamp = (s: string) => s === 'ativa' ? 'text-[#22C55E] bg-[#22C55E]/10 border-[#22C55E]/30' : s === 'pausada' ? 'text-amber-400 bg-amber-500/10 border-amber-500/30' : 'text-slate-400 bg-white/5 border-white/10';

const PITCH_EXEMPLO = `Pulse é o sistema de controle de produção da WeGrow para fábricas pequenas e médias que produzem sob encomenda (carrocerias, móveis, metalúrgicas, esquadrias).
Dores que resolve: não saber em que etapa está cada pedido, atraso de entrega descoberto tarde, retrabalho, cliente ligando pra perguntar do pedido, dono precisando estar no chão de fábrica pra saber de tudo.
Como funciona: cada pedido vira um card que passa pelas etapas da produção no celular/tablet; o dono vê tudo num painel; o cliente pode acompanhar o andamento por link.
Prova: já usado por fábrica de carrocerias da região. Implantação em poucos dias, sem instalar nada.
Pedido: 15 minutos pra mostrar funcionando com um pedido real da fábrica.`;

const fmtData = (iso: string | null) => iso ? new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) : '—';

export default function CampanhasPage() {
  const { user, loading: authLoading } = useAuth();
  const isAdmin = ADMIN_EMAILS.includes(user?.email || '');
  const [token, setToken] = useState('');
  const [loading, setLoading] = useState(true);
  const [semTabela, setSemTabela] = useState(false);
  const [remetente, setRemetente] = useState(true);
  const [campanhas, setCampanhas] = useState<Campanha[]>([]);
  const [resumo, setResumo] = useState<Record<string, Record<string, number>>>({});
  const [prospects, setProspects] = useState<ProspectMin[]>([]);
  const [abertaId, setAbertaId] = useState<string | null>(null);
  const [criando, setCriando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    supabase.auth.getSession().then(({ data: { session } }) => { if (session?.access_token) setToken(session.access_token); });
  }, [user]);

  const api = useCallback(async (method: string, body?: any, qs = '') => {
    const res = await fetch(`/api/admin/campanhas${qs}`, {
      method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.erro || 'Erro na requisição.');
    return json;
  }, [token]);

  const carregar = useCallback(async () => {
    try {
      const j = await api('GET');
      setSemTabela(!!j.semTabela); setCampanhas(j.campanhas || []); setResumo(j.resumo || {});
      setProspects(j.prospects || []); setRemetente(j.remetente !== false);
    } catch (e: any) { setErro(e.message); } finally { setLoading(false); }
  }, [api]);

  useEffect(() => { if (token && isAdmin) carregar(); }, [token, isAdmin, carregar]);

  if (authLoading || (isAdmin && loading)) return <div className="flex justify-center py-24"><Loader2 className="animate-spin text-slate-500" /></div>;
  if (!isAdmin) return <div className="flex flex-col items-center py-24 text-slate-400 gap-2"><ShieldAlert /> Acesso restrito.</div>;

  if (abertaId) return <DetalheCampanha id={abertaId} api={api} prospects={prospects} remetente={remetente} voltar={() => { setAbertaId(null); carregar(); }} />;

  return (
    <div className="max-w-7xl mx-auto py-6 text-white space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-semibold flex items-center gap-2"><Megaphone size={22} className="text-[#22C55E]" /> Campanhas</h1>
          <p className="text-sm text-slate-400 mt-1">Prospecção ativa por produto: a IA escreve a abordagem de cada empresa, você aprova e os e-mails saem sozinhos.</p>
        </div>
        <button onClick={() => setCriando(true)} disabled={semTabela} className="flex items-center gap-2 bg-[#22C55E] hover:bg-[#16A34A] disabled:opacity-40 text-[#0B1120] px-4 py-2.5 rounded-xl text-sm font-semibold">
          <Plus size={16} /> Nova campanha
        </button>
      </div>

      {erro && <div className="bg-red-500/10 border border-red-500/20 text-red-400 text-sm p-3 rounded-xl">{erro}</div>}
      {semTabela && <Aviso>As tabelas de campanhas ainda não existem no banco (migração <code>20261216150000_campanhas.sql</code>).</Aviso>}
      {!remetente && !semTabela && <Aviso>Os e-mails ainda <b>não saem</b>: falta o remetente de prospecção (<code>CAMPANHA_FROM_EMAIL</code>) num subdomínio próprio no Resend. Dá pra montar a lista e gerar as mensagens enquanto isso.</Aviso>}

      {campanhas.length === 0 && !semTabela ? (
        <div className="bg-white/5 border border-white/10 rounded-2xl p-10 text-center text-slate-400 text-sm">Nenhuma campanha ainda. Crie a primeira — por exemplo, “Pulse — fábricas do Alto Vale”.</div>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {campanhas.map(c => {
            const r = resumo[c.id] || {};
            const total = Object.values(r).reduce((a, b) => a + b, 0);
            const enviados = (r.enviado || 0) + (r.respondeu || 0) + (r.interessado || 0) + (r.sem_interesse || 0) + (r.descadastrou || 0);
            return (
              <button key={c.id} onClick={() => setAbertaId(c.id)} className="text-left bg-white/5 border border-white/10 hover:border-white/20 rounded-2xl p-5 transition-colors">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold truncate">{c.nome}</p>
                    <p className="text-xs text-slate-500 mt-0.5">{c.produto || 'Sem produto'} · criada {fmtData(c.created_at)}</p>
                  </div>
                  <span className={`text-[11px] px-2 py-0.5 rounded-full border ${corCamp(c.status)}`}>{STATUS_CAMP[c.status]}</span>
                </div>
                <div className="grid grid-cols-4 gap-2 mt-4 text-center">
                  {[['Empresas', total], ['Enviados', enviados], ['Responderam', (r.respondeu || 0) + (r.interessado || 0) + (r.sem_interesse || 0)], ['Interessados', r.interessado || 0]].map(([l, v]) => (
                    <div key={l as string}><p className="text-lg font-semibold">{v}</p><p className="text-[10px] text-slate-500">{l}</p></div>
                  ))}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {criando && <NovaCampanha fechar={() => setCriando(false)} criar={async (dados) => {
        const j = await api('POST', { acao: 'criar', ...dados });
        setCriando(false); setAbertaId(j.campanha.id);
      }} />}
    </div>
  );
}

function Aviso({ children }: { children: React.ReactNode }) {
  return <div className="flex items-start gap-2 bg-amber-500/10 border border-amber-500/25 text-amber-300 text-sm p-3 rounded-xl"><AlertTriangle size={16} className="shrink-0 mt-0.5" /><div>{children}</div></div>;
}

const inputCls = 'w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-[#22C55E]';
const labelCls = 'text-[11px] font-medium text-slate-400 mb-1 block';

function Modal({ titulo, fechar, children, largo }: { titulo: string; fechar: () => void; children: React.ReactNode; largo?: boolean }) {
  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-start sm:items-center justify-center p-3" onClick={fechar}>
      <div onClick={e => e.stopPropagation()} className={`bg-[#0F172A] border border-white/10 rounded-2xl w-full ${largo ? 'max-w-3xl' : 'max-w-lg'} max-h-[calc(100dvh-1.5rem)] overflow-y-auto`}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10 sticky top-0 bg-[#0F172A] z-10">
          <p className="font-semibold text-white">{titulo}</p>
          <button onClick={fechar} className="text-slate-400 hover:text-white"><X size={18} /></button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

function NovaCampanha({ fechar, criar }: { fechar: () => void; criar: (d: any) => Promise<void> }) {
  const [d, setD] = useState({ nome: '', produto: '', pitch: '', assinatura: 'Willian\nWeGrow — sistemas para empresas do Alto Vale\nwegrow.app.br', limite_diario: 20 });
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  return (
    <Modal titulo="Nova campanha" fechar={fechar}>
      <div className="space-y-3">
        <div><label className={labelCls}>Nome</label><input className={inputCls} value={d.nome} onChange={e => setD({ ...d, nome: e.target.value })} placeholder="Pulse — fábricas do Alto Vale" /></div>
        <div><label className={labelCls}>Produto</label><input className={inputCls} value={d.produto} onChange={e => setD({ ...d, produto: e.target.value })} placeholder="Pulse" /></div>
        <div>
          <div className="flex items-center justify-between"><label className={labelCls}>Pitch (o que a IA usa pra escrever)</label>
            <button type="button" onClick={() => setD({ ...d, pitch: PITCH_EXEMPLO, produto: d.produto || 'Pulse' })} className="text-[11px] text-[#22C55E] hover:underline mb-1">usar exemplo do Pulse</button></div>
          <textarea className={`${inputCls} min-h-[150px]`} value={d.pitch} onChange={e => setD({ ...d, pitch: e.target.value })} placeholder="O que é, quais dores resolve, prova, o que pedir (ex.: 15 minutos de demonstração)" />
        </div>
        <div><label className={labelCls}>Assinatura dos e-mails</label><textarea className={`${inputCls} min-h-[70px]`} value={d.assinatura} onChange={e => setD({ ...d, assinatura: e.target.value })} /></div>
        <div><label className={labelCls}>Máximo de e-mails por dia</label><input type="number" min={1} max={200} className={inputCls} value={d.limite_diario} onChange={e => setD({ ...d, limite_diario: Number(e.target.value) })} /></div>
        {erro && <p className="text-red-400 text-sm">{erro}</p>}
        <button disabled={salvando || !d.nome.trim()} onClick={async () => { setSalvando(true); setErro(null); try { await criar(d); } catch (e: any) { setErro(e.message); setSalvando(false); } }}
          className="w-full bg-[#22C55E] hover:bg-[#16A34A] disabled:opacity-40 text-[#0B1120] py-2.5 rounded-xl text-sm font-semibold flex items-center justify-center gap-2">
          {salvando && <Loader2 size={14} className="animate-spin" />} Criar campanha
        </button>
      </div>
    </Modal>
  );
}

function DetalheCampanha({ id, api, prospects, remetente, voltar }: { id: string; api: (m: string, b?: any, qs?: string) => Promise<any>; prospects: ProspectMin[]; remetente: boolean; voltar: () => void }) {
  const [camp, setCamp] = useState<Campanha | null>(null);
  const [contatos, setContatos] = useState<Contato[]>([]);
  const [filtro, setFiltro] = useState<string>('todos');
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);
  const [adicionando, setAdicionando] = useState(false);
  const [editandoPitch, setEditandoPitch] = useState(false);
  const [aberto, setAberto] = useState<Contato | null>(null);

  const carregar = useCallback(async () => {
    const j = await api('GET', undefined, `?id=${id}`);
    setCamp(j.campanha); setContatos(j.contatos || []);
  }, [api, id]);
  useEffect(() => { carregar().catch(e => setMsg({ tipo: 'erro', texto: e.message })); }, [carregar]);

  const contagem = useMemo(() => {
    const c: Record<string, number> = {};
    for (const ct of contatos) c[ct.status] = (c[ct.status] || 0) + 1;
    return c;
  }, [contatos]);
  const visiveis = filtro === 'todos' ? contatos : contatos.filter(c => c.status === filtro);
  const selecionados = contatos.filter(c => sel.has(c.id));
  const alvoGerar = (selecionados.length ? selecionados : contatos.filter(c => c.status === 'novo'));
  const alvoAprovar = (selecionados.length ? selecionados : contatos.filter(c => c.status === 'pronto')).filter(c => ['pronto', 'erro'].includes(c.status) && c.email && c.email_corpo);

  const salvarCamp = async (patch: Partial<Campanha>) => {
    if (!camp) return;
    setCamp({ ...camp, ...patch });
    await api('PATCH', { campanha_id: camp.id, ...patch }).catch(e => setMsg({ tipo: 'erro', texto: e.message }));
  };

  const gerar = async () => {
    const alvo = alvoGerar;
    if (!alvo.length) return;
    let feitos = 0; const erros: string[] = [];
    for (let i = 0; i < alvo.length; i += 6) {
      setOcupado(`Escrevendo mensagens… ${feitos}/${alvo.length}`);
      try {
        const j = await api('POST', { acao: 'gerar', ids: alvo.slice(i, i + 6).map(c => c.id) });
        feitos += j.gerados || 0; erros.push(...(j.erros || []));
      } catch (e: any) { erros.push(e.message); }
    }
    setOcupado(null); setSel(new Set()); await carregar();
    setMsg(erros.length ? { tipo: 'erro', texto: `${feitos} geradas; ${erros.length} com erro: ${erros.slice(0, 2).join(' | ')}` } : { tipo: 'ok', texto: `${feitos} abordagens escritas. Revise e aprove.` });
  };

  const aprovar = async () => {
    setOcupado('Aprovando…');
    try {
      const j = await api('POST', { acao: 'aprovar', ids: alvoAprovar.map(c => c.id) });
      setMsg({ tipo: 'ok', texto: `${j.aprovados} na fila de envio${camp?.status !== 'ativa' ? ' — ative a campanha pra começar a enviar' : ''}.` });
    } catch (e: any) { setMsg({ tipo: 'erro', texto: e.message }); }
    setOcupado(null); setSel(new Set()); carregar();
  };

  const enviarAgora = async () => {
    setOcupado('Enviando…');
    try { const j = await api('POST', { acao: 'enviar_agora', campanha_id: id }); setMsg({ tipo: j.erros?.length ? 'erro' : 'ok', texto: `${j.enviados} e-mails enviados${j.erros?.length ? `; erros: ${j.erros.slice(0, 2).join(' | ')}` : ''}.` }); }
    catch (e: any) { setMsg({ tipo: 'erro', texto: e.message }); }
    setOcupado(null); carregar();
  };

  if (!camp) return <div className="flex justify-center py-24"><Loader2 className="animate-spin text-slate-500" /></div>;
  const naFila = (contagem.aprovado || 0) + contatos.filter(c => c.status === 'enviado' && c.proximo_envio_em).length;

  return (
    <div className="max-w-7xl mx-auto py-6 text-white space-y-5">
      <button onClick={voltar} className="flex items-center gap-1.5 text-sm text-slate-400 hover:text-white"><ArrowLeft size={15} /> Campanhas</button>

      <div className="bg-white/5 border border-white/10 rounded-2xl p-5 space-y-4">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div className="min-w-0">
            <input value={camp.nome} onChange={e => setCamp({ ...camp, nome: e.target.value })} onBlur={e => salvarCamp({ nome: e.target.value })}
              className="bg-transparent text-xl font-semibold outline-none w-full" />
            <p className="text-xs text-slate-500 mt-1">{camp.produto || 'Sem produto'} · até {camp.limite_diario} e-mails por dia · lembretes após {camp.dias_lembrete.join(' e ')} dias</p>
          </div>
          <div className="flex items-center gap-2">
            <select value={camp.status} onChange={e => salvarCamp({ status: e.target.value })} className={`text-sm rounded-lg px-3 py-2 border outline-none bg-transparent ${corCamp(camp.status)}`}>
              {Object.entries(STATUS_CAMP).map(([k, v]) => <option key={k} value={k} className="bg-[#0B1120] text-white">{v}</option>)}
            </select>
            <button onClick={() => setEditandoPitch(true)} className="text-sm bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg px-3 py-2">Configurar</button>
          </div>
        </div>
        {!remetente && <Aviso>E-mails ainda não saem: falta o remetente de prospecção (<code>CAMPANHA_FROM_EMAIL</code>). Os directs do Instagram e o roteiro de ligação já dá pra usar.</Aviso>}
        {camp.status !== 'ativa' && naFila > 0 && <Aviso>{naFila} e-mails aprovados esperando. Mude a campanha pra <b>Ativa</b> pra eles saírem (dias úteis, 9h30).</Aviso>}

        <div className="flex flex-wrap items-center gap-2">
          <button onClick={() => setAdicionando(true)} className="flex items-center gap-2 bg-white/5 hover:bg-white/10 border border-white/10 px-3 py-2 rounded-lg text-sm"><Users size={15} /> Adicionar empresas</button>
          <button onClick={gerar} disabled={!!ocupado || !alvoGerar.length} className="flex items-center gap-2 bg-violet-500/15 hover:bg-violet-500/25 border border-violet-500/30 text-violet-300 disabled:opacity-40 px-3 py-2 rounded-lg text-sm">
            <Sparkles size={15} /> Escrever com IA ({alvoGerar.length})
          </button>
          <button onClick={aprovar} disabled={!!ocupado || !alvoAprovar.length} className="flex items-center gap-2 bg-blue-500/15 hover:bg-blue-500/25 border border-blue-500/30 text-blue-300 disabled:opacity-40 px-3 py-2 rounded-lg text-sm">
            <CheckCircle2 size={15} /> Aprovar e-mails ({alvoAprovar.length})
          </button>
          <button onClick={enviarAgora} disabled={!!ocupado || !remetente || camp.status !== 'ativa' || !naFila} className="flex items-center gap-2 bg-[#22C55E] hover:bg-[#16A34A] text-[#0B1120] disabled:opacity-40 px-3 py-2 rounded-lg text-sm font-semibold">
            <Send size={15} /> Enviar fila agora
          </button>
          {ocupado && <span className="text-sm text-slate-400 flex items-center gap-2"><Loader2 size={14} className="animate-spin" /> {ocupado}</span>}
          {sel.size > 0 && <button onClick={() => setSel(new Set())} className="text-xs text-slate-400 hover:text-white">limpar seleção ({sel.size})</button>}
        </div>
        {msg && <p className={`text-sm ${msg.tipo === 'ok' ? 'text-[#22C55E]' : 'text-red-400'}`}>{msg.texto}</p>}
      </div>

      <div className="flex flex-wrap gap-1.5">
        {[['todos', 'Todas', contatos.length], ...Object.keys(STATUS_CT).filter(k => contagem[k]).map(k => [k, STATUS_CT[k].label, contagem[k]])].map(([k, l, n]) => (
          <button key={k as string} onClick={() => setFiltro(k as string)} className={`text-xs px-3 py-1.5 rounded-full border ${filtro === k ? 'border-[#22C55E] text-white bg-[#22C55E]/10' : 'border-white/10 text-slate-400 hover:text-white'}`}>{l} <span className="text-slate-500">{n}</span></button>
        ))}
      </div>

      <div className="bg-white/5 border border-white/10 rounded-2xl overflow-x-auto">
        <table className="w-full text-sm min-w-[760px]">
          <thead><tr className="text-left text-[11px] text-slate-500 border-b border-white/10">
            <th className="p-3 w-8"><input type="checkbox" checked={visiveis.length > 0 && visiveis.every(c => sel.has(c.id))} onChange={e => setSel(e.target.checked ? new Set(visiveis.map(c => c.id)) : new Set())} /></th>
            <th className="p-3">Empresa</th><th className="p-3">Contatos</th><th className="p-3">Situação</th><th className="p-3">E-mails</th><th className="p-3">Próximo</th><th className="p-3">Instagram</th>
          </tr></thead>
          <tbody>
            {visiveis.length === 0 && <tr><td colSpan={7} className="p-8 text-center text-slate-500">Nenhuma empresa {filtro === 'todos' ? 'ainda — clique em “Adicionar empresas”' : 'nesta situação'}.</td></tr>}
            {visiveis.map(c => (
              <tr key={c.id} className="border-b border-white/5 last:border-0 hover:bg-white/[0.03] cursor-pointer" onClick={() => setAberto(c)}>
                <td className="p-3" onClick={e => e.stopPropagation()}><input type="checkbox" checked={sel.has(c.id)} onChange={e => { const n = new Set(sel); if (e.target.checked) n.add(c.id); else n.delete(c.id); setSel(n); }} /></td>
                <td className="p-3"><p className="font-medium">{c.empresa}</p><p className="text-xs text-slate-500">{[c.cidade, c.segmento].filter(Boolean).join(' · ')}</p></td>
                <td className="p-3"><div className="flex gap-2 text-slate-500">
                  <Mail size={14} className={c.email ? 'text-[#22C55E]' : ''} /><Instagram size={14} className={c.instagram ? 'text-pink-400' : ''} /><Phone size={14} className={c.telefone ? 'text-sky-400' : ''} /><Globe size={14} className={c.site ? 'text-slate-300' : ''} />
                </div></td>
                <td className="p-3"><span className={`text-[11px] px-2 py-0.5 rounded-full border ${STATUS_CT[c.status]?.cor}`}>{STATUS_CT[c.status]?.label || c.status}</span>{c.erro && <p className="text-[10px] text-red-400 mt-1 max-w-[180px] truncate" title={c.erro}>{c.erro}</p>}</td>
                <td className="p-3 text-slate-400">{c.etapa}/{1 + Math.min(c.lembretes?.length || 0, camp.dias_lembrete.length)}{c.ultimo_envio_em && <span className="text-xs text-slate-500"> · {fmtData(c.ultimo_envio_em)}</span>}</td>
                <td className="p-3 text-slate-400">{c.proximo_envio_em ? fmtData(c.proximo_envio_em) : '—'}</td>
                <td className="p-3 text-slate-400">{c.instagram_enviado_em ? <span className="text-pink-400 text-xs">enviado {fmtData(c.instagram_enviado_em)}</span> : c.instagram && c.instagram_msg ? <span className="text-xs">pendente</span> : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {adicionando && <AdicionarEmpresas prospects={prospects} jaNaCampanha={new Set(contatos.map(c => c.prospect_id).filter(Boolean) as string[])} fechar={() => setAdicionando(false)}
        importar={async (dados) => { const j = await api('POST', { acao: 'importar', campanha_id: id, ...dados }); setAdicionando(false); setMsg({ tipo: 'ok', texto: `${j.inseridos} empresas adicionadas${j.ignorados ? ` (${j.ignorados} já estavam)` : ''}.` }); carregar(); }} />}

      {editandoPitch && (
        <Modal titulo="Configurar campanha" fechar={() => setEditandoPitch(false)}>
          <div className="space-y-3">
            <div><label className={labelCls}>Produto</label><input className={inputCls} defaultValue={camp.produto || ''} onBlur={e => salvarCamp({ produto: e.target.value })} /></div>
            <div><label className={labelCls}>Pitch</label><textarea className={`${inputCls} min-h-[180px]`} defaultValue={camp.pitch || ''} onBlur={e => salvarCamp({ pitch: e.target.value })} /></div>
            <div><label className={labelCls}>Assinatura</label><textarea className={`${inputCls} min-h-[70px]`} defaultValue={camp.assinatura || ''} onBlur={e => salvarCamp({ assinatura: e.target.value })} /></div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className={labelCls}>E-mails por dia</label><input type="number" min={1} max={200} className={inputCls} defaultValue={camp.limite_diario} onBlur={e => salvarCamp({ limite_diario: Math.max(1, Math.min(200, Number(e.target.value) || 20)) })} /></div>
              <div><label className={labelCls}>Lembretes após (dias)</label><input className={inputCls} defaultValue={camp.dias_lembrete.join(', ')} onBlur={e => { const d = e.target.value.split(/[,; ]+/).map(Number).filter(n => n > 0).slice(0, 2); salvarCamp({ dias_lembrete: d }); }} /></div>
            </div>
            <p className="text-[11px] text-slate-500">Mudanças no pitch valem para as próximas mensagens geradas.</p>
            <button onClick={() => setEditandoPitch(false)} className="w-full bg-white/10 hover:bg-white/15 py-2.5 rounded-xl text-sm">Fechar</button>
          </div>
        </Modal>
      )}

      {aberto && <ContatoModal contato={aberto} api={api} fechar={() => setAberto(null)} atualizar={async () => { await carregar(); }} />}
    </div>
  );
}

function AdicionarEmpresas({ prospects, jaNaCampanha, fechar, importar }: { prospects: ProspectMin[]; jaNaCampanha: Set<string>; fechar: () => void; importar: (d: any) => Promise<void> }) {
  const [aba, setAba] = useState<'prospeccao' | 'colar'>('prospeccao');
  const [marcados, setMarcados] = useState<Set<string>>(new Set());
  const [busca, setBusca] = useState('');
  const [texto, setTexto] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const lista = prospects.filter(p => !jaNaCampanha.has(p.id) && !['cliente', 'perdido'].includes(p.status) && (`${p.nome} ${p.cidade} ${p.segmento}`).toLowerCase().includes(busca.toLowerCase()));
  const linhas = texto.split('\n').map(l => l.trim()).filter(Boolean).map(l => {
    const [empresa, cidade, segmento, email, instagram, site, contexto, telefone] = l.split(/\t|;/).map(s => s?.trim() || '');
    return { empresa, cidade, segmento, email, instagram, site, contexto, telefone };
  }).filter(l => l.empresa && l.empresa.toLowerCase() !== 'empresa');

  const enviar = async () => {
    setSalvando(true); setErro(null);
    try { await importar(aba === 'prospeccao' ? { prospect_ids: [...marcados] } : { contatos: linhas }); }
    catch (e: any) { setErro(e.message); setSalvando(false); }
  };

  return (
    <Modal titulo="Adicionar empresas" fechar={fechar} largo>
      <div className="flex gap-1 mb-4">
        {([['prospeccao', 'Da Prospecção'], ['colar', 'Colar lista']] as const).map(([k, l]) => (
          <button key={k} onClick={() => setAba(k)} className={`text-sm px-3 py-1.5 rounded-lg ${aba === k ? 'bg-white/10 text-white' : 'text-slate-400 hover:text-white'}`}>{l}</button>
        ))}
      </div>
      {aba === 'prospeccao' ? (
        <div className="space-y-3">
          <input className={inputCls} placeholder="Buscar por nome, cidade ou segmento" value={busca} onChange={e => setBusca(e.target.value)} />
          <div className="max-h-[50vh] overflow-y-auto border border-white/10 rounded-lg divide-y divide-white/5">
            {lista.length === 0 && <p className="p-4 text-sm text-slate-500 text-center">Nada pra adicionar.</p>}
            {lista.map(p => (
              <label key={p.id} className="flex items-center gap-3 px-3 py-2 hover:bg-white/[0.03] cursor-pointer">
                <input type="checkbox" checked={marcados.has(p.id)} onChange={e => { const n = new Set(marcados); if (e.target.checked) n.add(p.id); else n.delete(p.id); setMarcados(n); }} />
                <span className="flex-1 min-w-0"><span className="text-sm text-white">{p.nome}</span> <span className="text-xs text-slate-500">{[p.cidade, p.segmento].filter(Boolean).join(' · ')}</span></span>
                {p.contato?.includes('@') ? <Mail size={13} className="text-[#22C55E]" /> : <span className="text-[10px] text-slate-600">sem e-mail</span>}
              </label>
            ))}
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <p className="text-xs text-slate-400">Uma empresa por linha, campos separados por <b>;</b> ou colados do Excel/Planilhas, nesta ordem:</p>
          <p className="text-xs text-slate-300 font-mono bg-white/5 rounded-lg p-2">Empresa; Cidade; Segmento; E-mail; Instagram; Site; O que faz; Telefone</p>
          <textarea className={`${inputCls} min-h-[220px] font-mono text-xs`} value={texto} onChange={e => setTexto(e.target.value)} placeholder="Metalúrgica Exemplo; Rio do Sul; Metalúrgica; contato@exemplo.com.br; @metalurgicaexemplo; exemplo.com.br; estruturas metálicas sob encomenda; 47 3521-0000" />
          <p className="text-xs text-slate-500">{linhas.length} empresas reconhecidas · use só contatos que a própria empresa divulga (site, Instagram, Google).</p>
        </div>
      )}
      {erro && <p className="text-red-400 text-sm mt-3">{erro}</p>}
      <button onClick={enviar} disabled={salvando || (aba === 'prospeccao' ? !marcados.size : !linhas.length)} className="mt-4 w-full bg-[#22C55E] hover:bg-[#16A34A] disabled:opacity-40 text-[#0B1120] py-2.5 rounded-xl text-sm font-semibold flex items-center justify-center gap-2">
        {salvando && <Loader2 size={14} className="animate-spin" />} Adicionar {aba === 'prospeccao' ? marcados.size : linhas.length}
      </button>
    </Modal>
  );
}

function ContatoModal({ contato, api, fechar, atualizar }: { contato: Contato; api: (m: string, b?: any, qs?: string) => Promise<any>; fechar: () => void; atualizar: () => Promise<void> }) {
  const [c, setC] = useState<Contato>(contato);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const travado = !['novo', 'pronto', 'erro'].includes(c.status);

  const salvar = async (patch: Partial<Contato>) => {
    setC(prev => ({ ...prev, ...patch }));
    try { await api('PATCH', { id: c.id, ...patch }); } catch (e: any) { setAviso(e.message); }
  };
  const recarregar = async () => { const j = await api('GET', undefined, `?id=${c.campanha_id}`); const n = (j.contatos || []).find((x: Contato) => x.id === c.id); if (n) setC(n); await atualizar(); };

  const gerar = async () => {
    setOcupado('Escrevendo…'); setAviso(null);
    try { const j = await api('POST', { acao: 'gerar', ids: [c.id] }); if (j.erros?.length) setAviso(j.erros[0]); await recarregar(); }
    catch (e: any) { setAviso(e.message); }
    setOcupado(null);
  };
  const resultado = async (status: string) => {
    setOcupado('Salvando…');
    try { await api('POST', { acao: 'resultado', id: c.id, status }); await recarregar(); setAviso(status === 'interessado' ? 'Marcado como interessado e levado pro funil da Prospecção (Avançado).' : 'Sequência de e-mails parada.'); }
    catch (e: any) { setAviso(e.message); }
    setOcupado(null);
  };
  const instagram = async () => {
    if (c.instagram_msg) await navigator.clipboard.writeText(c.instagram_msg).catch(() => {});
    if (c.instagram) window.open(`https://instagram.com/${c.instagram}`, '_blank', 'noopener');
    await api('POST', { acao: 'instagram', id: c.id }).catch(() => {});
    setC(prev => ({ ...prev, instagram_enviado_em: new Date().toISOString() }));
    setAviso('Mensagem copiada — cole no direct e envie.');
    atualizar();
  };
  const apagar = async () => { await api('DELETE', undefined, `?contato=${c.id}`); await atualizar(); fechar(); };

  return (
    <Modal titulo={c.empresa} fechar={fechar} largo>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`text-[11px] px-2 py-0.5 rounded-full border ${STATUS_CT[c.status]?.cor}`}>{STATUS_CT[c.status]?.label}</span>
          {c.etapa > 0 && <span className="text-xs text-slate-500">{c.etapa} e-mail(s) enviado(s) · último {fmtData(c.ultimo_envio_em)}</span>}
          <div className="ml-auto flex flex-wrap gap-2">
            <button onClick={() => resultado('respondeu')} disabled={!!ocupado} className="flex items-center gap-1.5 text-xs bg-violet-500/15 border border-violet-500/30 text-violet-300 px-2.5 py-1.5 rounded-lg"><MessageSquare size={13} /> Respondeu</button>
            <button onClick={() => resultado('interessado')} disabled={!!ocupado} className="flex items-center gap-1.5 text-xs bg-[#22C55E]/15 border border-[#22C55E]/30 text-[#22C55E] px-2.5 py-1.5 rounded-lg"><ThumbsUp size={13} /> Interessado</button>
            <button onClick={() => resultado('sem_interesse')} disabled={!!ocupado} className="flex items-center gap-1.5 text-xs bg-white/5 border border-white/10 text-slate-400 px-2.5 py-1.5 rounded-lg"><ThumbsDown size={13} /> Sem interesse</button>
          </div>
        </div>
        {aviso && <p className="text-sm text-amber-300">{aviso}</p>}

        <div className="grid sm:grid-cols-2 gap-3">
          {([['email', 'E-mail'], ['instagram', 'Instagram (@)'], ['telefone', 'Telefone'], ['site', 'Site'], ['cidade', 'Cidade'], ['segmento', 'Segmento']] as const).map(([k, l]) => (
            <div key={k}><label className={labelCls}>{l}</label><input className={inputCls} defaultValue={(c as any)[k] || ''} onBlur={e => { if (e.target.value !== ((c as any)[k] || '')) salvar({ [k]: e.target.value } as any); }} /></div>
          ))}
          <div className="sm:col-span-2"><label className={labelCls}>O que a empresa faz / observações (a IA usa isso)</label><textarea className={`${inputCls} min-h-[60px]`} defaultValue={c.contexto || ''} onBlur={e => salvar({ contexto: e.target.value })} /></div>
        </div>

        <div className="border-t border-white/10 pt-4 space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-sm font-semibold flex items-center gap-2"><Mail size={15} /> E-mail</p>
            <button onClick={gerar} disabled={!!ocupado || travado} className="flex items-center gap-1.5 text-xs bg-violet-500/15 border border-violet-500/30 text-violet-300 disabled:opacity-40 px-2.5 py-1.5 rounded-lg">
              {ocupado === 'Escrevendo…' ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />} {c.email_corpo ? 'Reescrever' : 'Escrever com IA'}
            </button>
          </div>
          {travado && <p className="text-[11px] text-slate-500">Já está na fila ou enviado: os textos ficam travados pra sequência não mudar no meio.</p>}
          <input key={`a${c.email_assunto}`} className={inputCls} disabled={travado} placeholder="Assunto" defaultValue={c.email_assunto || ''} onBlur={e => salvar({ email_assunto: e.target.value })} />
          <textarea key={`c${c.email_corpo?.length}`} className={`${inputCls} min-h-[170px]`} disabled={travado} placeholder="Corpo do 1º e-mail" defaultValue={c.email_corpo || ''} onBlur={e => salvar({ email_corpo: e.target.value })} />
          {[0, 1].map(i => (
            <div key={i}><label className={labelCls}>Lembrete {i + 1}</label>
              <textarea key={`l${i}${c.lembretes?.[i]?.length}`} className={`${inputCls} min-h-[80px]`} disabled={travado} defaultValue={c.lembretes?.[i] || ''} onBlur={e => { const l = [...(c.lembretes || [])]; l[i] = e.target.value; salvar({ lembretes: l.filter(Boolean) }); }} /></div>
          ))}
        </div>

        <div className="border-t border-white/10 pt-4 space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-sm font-semibold flex items-center gap-2"><Instagram size={15} /> Direct do Instagram</p>
            <button onClick={instagram} disabled={!c.instagram_msg} className="flex items-center gap-1.5 text-xs bg-pink-500/15 border border-pink-500/30 text-pink-300 disabled:opacity-40 px-2.5 py-1.5 rounded-lg">
              <Copy size={13} /> {c.instagram ? 'Copiar e abrir perfil' : 'Copiar mensagem'}
            </button>
          </div>
          {c.instagram_enviado_em && <p className="text-[11px] text-pink-400">Marcado como enviado em {fmtData(c.instagram_enviado_em)}</p>}
          <textarea key={`i${c.instagram_msg?.length}`} className={`${inputCls} min-h-[80px]`} defaultValue={c.instagram_msg || ''} onBlur={e => salvar({ instagram_msg: e.target.value })} />
        </div>

        <div className="border-t border-white/10 pt-4 space-y-2">
          <p className="text-sm font-semibold flex items-center gap-2"><Phone size={15} /> Roteiro de ligação</p>
          <textarea key={`r${c.roteiro_ligacao?.length}`} className={`${inputCls} min-h-[120px]`} defaultValue={c.roteiro_ligacao || ''} onBlur={e => salvar({ roteiro_ligacao: e.target.value })} />
        </div>

        <div className="border-t border-white/10 pt-4 flex justify-end">
          <button onClick={apagar} className="flex items-center gap-1.5 text-xs text-slate-500 hover:text-red-400"><Trash2 size={13} /> Tirar da campanha</button>
        </div>
      </div>
    </Modal>
  );
}
