"use client";
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Loader2, ArrowLeft, AlertTriangle, Clock, UserCheck, ArrowUpRight, CheckCircle2, Plus, Search, X } from 'lucide-react';
import { apiChamados, SeloStatus, SeloTipo, SeloPrioridade, Conversa, Compositor, dataHora } from './shared';
import { situacaoPrazo, STATUS_LABEL, TIPO_LABEL, PRIORIDADE_LABEL, type StatusChamado } from '@/lib/chamadosRegras';

type Item = {
  id: number; empresa_id: string; empresa: { nome: string } | null; assunto: string; tipo: string; prioridade: string; nivel: string;
  status: string; atendido_por: string; responsavel_email: string | null; aberto_por_nome: string | null; canal: string;
  prazo_resposta: string | null; prazo_solucao: string | null; primeira_resposta_em: string | null; pausado_em: string | null;
  nao_lido_suporte: boolean; nota_satisfacao: number | null; created_at: string; updated_at: string;
};
type Visao = 'abertos' | 'n2' | 'resolvidos' | 'todos';

function Prazo({ c }: { c: Item }) {
  const s = situacaoPrazo(c);
  if (c.pausado_em) return <span className="text-[10px] text-purple-300 font-bold">pausado</span>;
  if (!s.alvo) return <span className="text-[10px] text-slate-600">—</span>;
  const cor = s.estado === 'vencido' ? 'text-red-400' : s.estado === 'atencao' ? 'text-amber-300' : 'text-slate-400';
  return <span className={`text-[10px] font-bold flex items-center gap-1 ${cor}`}>{s.estado === 'vencido' ? <AlertTriangle size={11}/> : <Clock size={11}/>}{!c.primeira_resposta_em ? 'resp.' : 'sol.'} {dataHora(s.alvo)}</span>;
}

// `base` = rota da página (ex.: /admin/chamados ou /parceiro/chamados), usada nos links.
export default function FilaChamados({ base, empresas }: { base: string; empresas?: { id: string; nome: string }[] }) {
  const params = useSearchParams();
  const router = useRouter();
  const aberto = Number(params.get('chamado')) || null;
  const [visao, setVisao] = useState<Visao>('abertos');
  const [dados, setDados] = useState<{ chamados: Item[]; quem: string; indicadores: any } | null>(null);
  const [busca, setBusca] = useState('');
  const [erro, setErro] = useState('');
  const [novo, setNovo] = useState(false);

  const carregar = useCallback(async () => {
    try { setDados(await apiChamados(`/api/suporte/chamados?visao=${visao}`)); setErro(''); }
    catch (e: any) { setErro(e.message); }
  }, [visao]);
  useEffect(() => { carregar(); const t = setInterval(carregar, 60000); return () => clearInterval(t); }, [carregar]);

  const lista = useMemo(() => {
    const q = busca.trim().toLowerCase();
    const itens = (dados?.chamados || []).filter(c => !q || `${c.id} ${c.assunto} ${c.empresa?.nome || ''} ${c.aberto_por_nome || ''}`.toLowerCase().includes(q));
    // Fila: vencidos primeiro, depois prioridade, depois o prazo mais próximo
    const peso = (c: Item) => { const s = situacaoPrazo(c); return s.estado === 'vencido' ? 0 : s.estado === 'atencao' ? 1 : 2; };
    return visao === 'resolvidos' ? itens : [...itens].sort((a, b) => peso(a) - peso(b) || a.prioridade.localeCompare(b.prioridade) || (a.prazo_resposta || '').localeCompare(b.prazo_resposta || ''));
  }, [dados, busca, visao]);

  if (aberto) return <DetalheSuporte id={aberto} voltar={() => { router.push(base); carregar(); }} />;

  const ind = dados?.indicadores;
  const vencidos = (dados?.chamados || []).filter(c => situacaoPrazo(c).estado === 'vencido').length;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          ['Na fila', visao === 'abertos' ? String(dados?.chamados.length ?? '—') : '—'],
          ['Prazo vencido', String(vencidos)],
          ['Resposta no prazo (30d)', ind?.respostaNoPrazoPct != null ? `${ind.respostaNoPrazoPct}%` : '—'],
          ['Nota média (30d)', ind?.notaMedia != null ? String(ind.notaMedia).replace('.', ',') : '—'],
        ].map(([l, v]) => (
          <div key={l} className="bg-[#1E293B]/50 border border-white/[0.08] rounded-2xl p-4">
            <p className="text-[9px] font-black uppercase tracking-widest text-slate-500">{l}</p>
            <p className={`text-2xl font-black mt-1 ${l === 'Prazo vencido' && vencidos > 0 ? 'text-red-400' : 'text-white'}`}>{v}</p>
          </div>
        ))}
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        <div className="flex bg-[#1E293B]/50 border border-white/[0.08] rounded-2xl p-1">
          {([['abertos', 'Abertos'], ['n2', 'N2'], ['resolvidos', 'Resolvidos'], ['todos', 'Todos']] as [Visao, string][]).map(([v, l]) => (
            <button key={v} onClick={() => setVisao(v)} className={`px-4 py-2 rounded-xl text-[11px] font-black uppercase tracking-widest ${visao === v ? 'bg-white text-[#0B1120]' : 'text-slate-400 hover:text-white'}`}>{l}</button>
          ))}
        </div>
        <div className="flex-1 min-w-[180px] flex items-center gap-2 bg-[#1E293B]/50 border border-white/[0.08] rounded-2xl px-3">
          <Search size={14} className="text-slate-500"/>
          <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Buscar por número, assunto ou cliente" className="flex-1 bg-transparent py-2.5 text-sm text-white outline-none"/>
        </div>
        {empresas && <button onClick={() => setNovo(true)} className="bg-[#22C55E] text-[#0B1120] px-4 py-2.5 rounded-2xl text-[11px] font-black uppercase tracking-widest flex items-center gap-1.5"><Plus size={14}/> Registrar</button>}
      </div>

      {novo && empresas && <NovoPeloSuporte empresas={empresas} fechar={() => setNovo(false)} criado={id => { setNovo(false); router.push(`${base}?chamado=${id}`); }}/>}
      {erro && <p className="text-red-300 text-sm">{erro}</p>}

      {!dados ? <Loader2 className="animate-spin text-slate-500 mx-auto"/> : lista.length === 0 ? (
        <div className="bg-[#1E293B]/50 border border-white/[0.08] rounded-[22px] p-10 text-center text-slate-500 text-sm">Nenhum chamado aqui.</div>
      ) : (
        <div className="bg-[#1E293B]/50 border border-white/[0.08] rounded-[22px] overflow-hidden divide-y divide-white/5">
          {lista.map(c => (
            <button key={c.id} onClick={() => router.push(`${base}?chamado=${c.id}`)} className="w-full text-left px-4 py-3 flex items-center gap-3 hover:bg-white/[0.03]">
              <SeloPrioridade p={c.prioridade}/>
              <span className="text-slate-500 text-xs font-black w-10">#{c.id}</span>
              <div className="flex-1 min-w-0">
                <p className="text-white text-sm font-bold truncate flex items-center gap-2">{c.nao_lido_suporte && <span className="w-2 h-2 rounded-full bg-[#22C55E] shrink-0"/>}{c.assunto}</p>
                <p className="text-[11px] text-slate-500 truncate">{c.empresa?.nome || '—'} · {c.aberto_por_nome || c.canal} · <SeloTipo tipo={c.tipo}/>{c.atendido_por === 'parceiro' && dados.quem === 'wegrow' && <span className="text-[9px] font-black uppercase tracking-widest text-sky-300"> · parceiro</span>}</p>
              </div>
              <div className="hidden md:block w-36"><Prazo c={c}/></div>
              <SeloStatus status={c.status}/>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function NovoPeloSuporte({ empresas, fechar, criado }: { empresas: { id: string; nome: string }[]; fechar: () => void; criado: (id: number) => void }) {
  const [f, setF] = useState({ empresa_id: '', contato: '', canal: 'whatsapp', tipo: 'duvida', prioridade: 'P3', assunto: '' });
  const campo = 'w-full bg-[#0F172A] border border-white/10 rounded-xl px-3 py-2.5 text-sm text-white outline-none';
  return (
    <div className="bg-[#1E293B]/50 border border-white/[0.08] rounded-[22px] p-5 space-y-3">
      <div className="flex items-center justify-between"><p className="text-white font-black uppercase italic">Registrar chamado</p><button onClick={fechar} className="text-slate-500 hover:text-white"><X size={16}/></button></div>
      <div className="grid md:grid-cols-3 gap-3">
        <select value={f.empresa_id} onChange={e => setF({ ...f, empresa_id: e.target.value })} className={campo}>
          <option value="">Cliente...</option>{empresas.map(e => <option key={e.id} value={e.id}>{e.nome}</option>)}
        </select>
        <input value={f.contato} onChange={e => setF({ ...f, contato: e.target.value })} placeholder="Quem pediu (nome)" className={campo}/>
        <select value={f.canal} onChange={e => setF({ ...f, canal: e.target.value })} className={campo}>
          <option value="whatsapp">WhatsApp</option><option value="email">E-mail</option><option value="telefone">Telefone</option>
        </select>
        <select value={f.tipo} onChange={e => setF({ ...f, tipo: e.target.value })} className={campo}>
          {Object.entries(TIPO_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select value={f.prioridade} onChange={e => setF({ ...f, prioridade: e.target.value })} className={campo}>
          {Object.entries(PRIORIDADE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <input value={f.assunto} onChange={e => setF({ ...f, assunto: e.target.value })} placeholder="Assunto" className={campo}/>
      </div>
      <Compositor placeholder="O que o cliente pediu" onEnviar={async texto => {
        if (!f.empresa_id || !f.assunto.trim()) throw new Error('Escolha o cliente e preencha o assunto.');
        const r = await apiChamados('/api/suporte/chamados', { method: 'POST', body: JSON.stringify({ ...f, texto }) });
        criado(r.id);
      }}/>
    </div>
  );
}

function DetalheSuporte({ id, voltar }: { id: number; voltar: () => void }) {
  const [d, setD] = useState<{ chamado: any; mensagens: any[]; quem: string } | null>(null);
  const [erro, setErro] = useState('');
  const [interno, setInterno] = useState(false);
  const [solucao, setSolucao] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const carregar = useCallback(async () => {
    try { setD(await apiChamados(`/api/suporte/chamados?id=${id}`)); } catch (e: any) { setErro(e.message); }
  }, [id]);
  useEffect(() => { carregar(); }, [carregar]);

  const acao = async (body: Record<string, unknown>) => {
    setOcupado(true);
    try { await apiChamados('/api/suporte/chamados', { method: 'PATCH', body: JSON.stringify({ id, ...body }) }); await carregar(); }
    catch (e: any) { setErro(e.message); } finally { setOcupado(false); }
  };

  if (!d) return erro ? <p className="text-red-300">{erro}</p> : <Loader2 className="animate-spin text-slate-500 mx-auto mt-10"/>;
  const c = d.chamado;
  const btn = 'px-3 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest border border-white/10 text-slate-300 hover:text-white hover:border-white/30 flex items-center gap-1.5 disabled:opacity-40';
  const sel = 'bg-[#0F172A] border border-white/10 rounded-xl px-3 py-2 text-xs text-white outline-none';
  const aberto = !['resolvido', 'fechado'].includes(c.status);

  return (
    <div className="grid lg:grid-cols-[1fr_300px] gap-5">
      <div className="space-y-4 min-w-0">
        <button onClick={voltar} className="text-slate-400 hover:text-white text-[10px] font-black uppercase tracking-widest flex items-center gap-1.5"><ArrowLeft size={13}/> Fila</button>
        <div className="bg-[#1E293B]/50 border border-white/[0.08] rounded-[22px] p-5">
          <p className="text-[10px] font-black uppercase tracking-widest text-slate-500 flex items-center gap-2 flex-wrap"><SeloPrioridade p={c.prioridade}/> Chamado #{c.id} · {c.empresa?.nome} · {c.nivel}</p>
          <h1 className="text-xl font-black italic uppercase tracking-tight text-white mt-2">{c.assunto}</h1>
          <p className="text-xs text-slate-500 mt-1">{c.aberto_por_nome || '—'}{c.aberto_por_email ? ` · ${c.aberto_por_email}` : ''} · {c.canal} · {dataHora(c.created_at)}</p>
          {c.tela && <p className="text-[11px] text-slate-600 mt-1 truncate">Tela: {c.tela}</p>}
        </div>
        <Conversa mensagens={d.mensagens} lado="suporte"/>
        {erro && <p className="text-red-300 text-sm">{erro}</p>}
        <Compositor placeholder={interno ? 'Nota interna: o cliente não vê' : 'Resposta ao cliente (vai por e-mail e aviso no sistema)'}
          onEnviar={async (texto, anexos) => { await apiChamados('/api/suporte/chamados', { method: 'PATCH', body: JSON.stringify({ id, acao: 'responder', texto, anexos, interno }) }); await carregar(); }}
          extra={<label className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-amber-300/80 cursor-pointer"><input type="checkbox" checked={interno} onChange={e => setInterno(e.target.checked)}/> Nota interna</label>}/>
      </div>

      <aside className="space-y-3 lg:pt-9">
        <div className="bg-[#1E293B]/50 border border-white/[0.08] rounded-[22px] p-4 space-y-3">
          <div className="flex items-center justify-between"><SeloStatus status={c.status}/><Prazo c={c}/></div>
          <p className="text-[11px] text-slate-500">Responsável: <span className="text-slate-300">{c.responsavel_email || 'ninguém'}</span></p>
          <button disabled={ocupado} onClick={() => acao({ acao: 'assumir' })} className={btn}><UserCheck size={12}/> Assumir</button>
          <div>
            <p className="text-[9px] font-black uppercase tracking-widest text-slate-500 mb-1">Classificação</p>
            <div className="flex gap-2">
              <select value={c.prioridade} onChange={e => acao({ acao: 'classificar', prioridade: e.target.value, tipo: c.tipo })} className={sel}>
                {Object.entries(PRIORIDADE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
              <select value={c.tipo} onChange={e => acao({ acao: 'classificar', prioridade: c.prioridade, tipo: e.target.value })} className={`${sel} flex-1`}>
                {Object.entries(TIPO_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </div>
          </div>
          <div>
            <p className="text-[9px] font-black uppercase tracking-widest text-slate-500 mb-1">Status</p>
            <select value={c.status} onChange={e => e.target.value !== 'resolvido' && acao({ acao: 'status', status: e.target.value })} className={`${sel} w-full`}>
              {(Object.keys(STATUS_LABEL) as StatusChamado[]).map(s => <option key={s} value={s} disabled={s === 'resolvido'}>{STATUS_LABEL[s]}</option>)}
            </select>
          </div>
          {c.nivel === 'N1' && aberto && <button disabled={ocupado} onClick={() => { const m = window.prompt('Para o N2: o problema, o passo a passo para reproduzir. (Anexe o print numa nota interna.)'); if (m !== null) acao({ acao: 'escalar', texto: m }); }} className={btn}><ArrowUpRight size={12}/> Escalar ao N2</button>}
        </div>
        {aberto && (
          <div className="bg-[#22C55E]/5 border border-[#22C55E]/20 rounded-[22px] p-4 space-y-2">
            <p className="text-[9px] font-black uppercase tracking-widest text-[#22C55E]">Resolver</p>
            <input value={solucao} onChange={e => setSolucao(e.target.value)} placeholder="A solução em uma frase" className={`${sel} w-full`}/>
            <button disabled={ocupado || !solucao.trim()} onClick={() => acao({ acao: 'status', status: 'resolvido', solucao })}
              className="w-full bg-[#22C55E] text-[#0B1120] px-3 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest flex items-center justify-center gap-1.5 disabled:opacity-40"><CheckCircle2 size={13}/> Marcar resolvido</button>
            <p className="text-[10px] text-slate-500">O cliente recebe aviso e o pedido de nota. Fecha sozinho em 3 dias úteis.</p>
          </div>
        )}
        {c.solucao && <div className="bg-[#1E293B]/50 border border-white/[0.08] rounded-[22px] p-4"><p className="text-[9px] font-black uppercase tracking-widest text-slate-500">Solução</p><p className="text-sm text-slate-200 mt-1">{c.solucao}</p></div>}
        {c.nota_satisfacao && <p className="text-xs text-slate-400 px-1">Nota do cliente: <b className="text-[#22C55E]">{c.nota_satisfacao}/5</b></p>}
      </aside>
    </div>
  );
}
