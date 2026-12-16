"use client";
import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/contexts/AuthContext';
import {
  ShieldAlert, Loader2, RefreshCw, Wallet, X, Save, Plus, Trash2, ChevronLeft, ChevronRight,
  Check, ArrowDownLeft, ArrowUpRight, Target, Pencil, ExternalLink, Repeat, CalendarDays, Undo2, AlertTriangle,
} from 'lucide-react';
import {
  calcularMes, projetar, metaVigente, compDe, somaMes, rotuloMes, hojeISO, dataNoMes, CAT_MENSALIDADE,
  type Lancamento, type Baixa, type Meta, type Pagamento, type Cliente, type Status, type ItemReceber, type ItemPagar,
} from './calculo';
import { SEGMENTOS, SEGMENTO_LABEL, type Segmento } from '@/lib/segmentos';

const ADMIN_EMAILS = (process.env.NEXT_PUBLIC_ADMIN_EMAILS || '').split(',').map(e => e.trim());

const CAT_SAIDA = ['ferramenta', 'infra', 'contabilidade', 'pessoal', 'marketing', 'comissao', 'imposto', 'outro'];
const CAT_ENTRADA = ['mensalidade', 'servico', 'implantacao', 'outro'];
const CAT_LABEL: Record<string, string> = {
  ferramenta: 'Ferramenta', infra: 'Infra', contabilidade: 'Contabilidade', pessoal: 'Pessoal', marketing: 'Marketing',
  comissao: 'Comissão', imposto: 'Imposto', outro: 'Outro', mensalidade: 'Mensalidade', servico: 'Serviço', implantacao: 'Implantação',
};
const STATUS_CFG: Record<Status, { label: string; cls: string }> = {
  pago:     { label: 'Pago',     cls: 'bg-[#22C55E]/10 text-[#22C55E] border-[#22C55E]/25' },
  parcial:  { label: 'Parcial',  cls: 'bg-sky-500/10 text-sky-400 border-sky-500/25' },
  aberto:   { label: 'Em aberto', cls: 'bg-white/5 text-slate-400 border-white/10' },
  vencido:  { label: 'Vencido',  cls: 'bg-red-500/10 text-red-400 border-red-500/25' },
  provisao: { label: 'Provisão', cls: 'bg-amber-500/10 text-amber-400 border-amber-500/25' },
};

const fmt = (v: number) => 'R$ ' + (v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtCurto = (v: number) => 'R$ ' + Math.round(v || 0).toLocaleString('pt-BR');
const dataBR = (iso: string | null) => iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : '—';
const pct = (a: number, b: number) => (b > 0 ? Math.max(0, Math.min(100, (a / b) * 100)) : 0);

type Aba = 'mes' | 'projecao' | 'fixos';
type Fechamento = { empresa_id: string; nome: string; segmento: Segmento | null; cliente_desde: string; valor_mensal: number; estagio: string };
type Rascunho = Partial<Lancamento>;

export default function FinanceiroPage() {
  const { user, loading: authLoading } = useAuth();
  const isAdmin = ADMIN_EMAILS.includes(user?.email || '');

  const [token, setToken] = useState('');
  const [loading, setLoading] = useState(true);
  const [semTabela, setSemTabela] = useState(false);
  const [semV2, setSemV2] = useState(false);
  const [lancamentos, setLancamentos] = useState<Lancamento[]>([]);
  const [baixas, setBaixas] = useState<Baixa[]>([]);
  const [metas, setMetas] = useState<Meta[]>([]);
  const [pagamentos, setPagamentos] = useState<Pagamento[]>([]);
  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [fechamentos, setFechamentos] = useState<Fechamento[]>([]);
  const [funil, setFunil] = useState<Record<string, number>>({});

  const compHoje = compDe(new Date());
  const [comp, setComp] = useState(compHoje);
  const [aba, setAba] = useState<Aba>('mes');
  const [mesesProjecao, setMesesProjecao] = useState(6);
  const [editando, setEditando] = useState<Rascunho | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    supabase.auth.getSession().then(({ data: { session } }) => { if (session?.access_token) setToken(session.access_token); });
  }, [user]);

  const api = useCallback(async (method: string, body?: any, query = '') => {
    const res = await fetch(`/api/admin/financeiro${query}`, {
      method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.erro || 'Erro ao salvar.');
    return json;
  }, [token]);

  const carregar = useCallback(async (silencioso = false) => {
    if (!silencioso) setLoading(true);
    try {
      const j = await api('GET');
      setSemTabela(!!j.semTabela); setSemV2(!!j.semV2);
      setLancamentos((j.itens || []).map((l: any) => ({ ...l, valor: Number(l.valor) })));
      setBaixas(j.baixas || []); setMetas(j.metas || []); setPagamentos(j.pagamentos || []); setClientes(j.clientes || []);
      setFechamentos(j.fechamentos || []); setFunil(j.funil || {});
    } catch (e: any) { setErro(e.message); }
    setLoading(false);
  }, [api]);

  useEffect(() => { if (token && isAdmin) carregar(); }, [token, isAdmin, carregar]);

  // Executa uma ação e recarrega em segundo plano; mostra o erro num aviso em vez de travar a tela.
  const executar = async (fn: () => Promise<any>, msg?: string) => {
    try { await fn(); if (msg) { setAviso(msg); setTimeout(() => setAviso(null), 2500); } }
    catch (e: any) { setErro(e.message); setTimeout(() => setErro(null), 5000); }
    carregar(true);
  };

  const base = useMemo(() => ({ lancamentos, baixas, pagamentos, clientes }), [lancamentos, baixas, pagamentos, clientes]);
  const mes = useMemo(() => calcularMes(base, comp), [base, comp]);
  const meta = (chave: string) => metaVigente(metas, chave, comp);

  // Saldo em caixa: agora gravado no banco (meta 'saldo_caixa'); o valor antigo do navegador
  // só aparece como sugestão até ser salvo uma vez.
  const saldoGravado = metaVigente(metas, 'saldo_caixa', compHoje);
  const [saldoLegado, setSaldoLegado] = useState(0);
  useEffect(() => { try { setSaldoLegado(parseFloat(localStorage.getItem('wegrow_saldo_inicial') || '0') || 0); } catch {} }, []);
  const saldoCaixa = saldoGravado ?? saldoLegado;

  const projecao = useMemo(() => projetar(base, compHoje, mesesProjecao, saldoCaixa), [base, compHoje, mesesProjecao, saldoCaixa]);
  const historico = useMemo(() => Array.from({ length: 6 }).map((_, i) => {
    const c = somaMes(comp, i - 5);
    const r = calcularMes(base, c);
    return { comp: c, label: rotuloMes(c, true), recebido: r.receitaRecebida, pago: r.despesaPaga, previstoR: r.receitaPrevista, previstoD: r.despesaPrevista };
  }), [base, comp]);

  const descricoesConhecidas = useMemo(() => {
    const m = new Map<string, Lancamento>();
    [...lancamentos].sort((a, b) => a.data.localeCompare(b.data)).forEach(l => { if (!l.empresa_id) m.set(l.descricao, l); });
    return m;
  }, [lancamentos]);

  // ── Ações ──────────────────────────────────────────────────────────────
  const salvarMeta = (chave: string, valor: number | null, competencia = comp) =>
    executar(() => api('POST', { acao: 'meta', competencia, chave, valor }), 'Meta salva');

  const definirSegmento = (empresa_id: string, segmento: string) => {
    setFechamentos(prev => prev.map(f => f.empresa_id === empresa_id ? { ...f, segmento: (segmento || null) as Segmento | null } : f));
    return executar(async () => {
      const res = await fetch('/api/admin/empresas', { method: 'PATCH', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ id: empresa_id, segmento: segmento || null }) });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).erro || 'Erro ao salvar o segmento.');
    }, 'Segmento salvo');
  };

  const alternarFixo = (l: Lancamento, baixa: Baixa | undefined, valor?: number) => {
    if (baixa && valor == null) {
      setBaixas(prev => prev.filter(b => b.id !== baixa.id));
      return executar(() => api('DELETE', undefined, `?baixa=${baixa.id}`));
    }
    const v = valor ?? l.valor;
    setBaixas(prev => [...prev.filter(b => !(b.lancamento_id === l.id && b.competencia === comp)),
      { id: -1, lancamento_id: l.id, competencia: comp, valor: v, pago_em: hojeISO() }]);
    return executar(() => api('POST', { acao: 'baixa', lancamento_id: l.id, competencia: comp, valor: v,
      pago_em: comp === compHoje ? hojeISO() : dataNoMes(comp, l.dia_vencimento || 1) }));
  };

  const alternarAvulso = (l: Lancamento) => {
    setLancamentos(prev => prev.map(x => x.id === l.id ? { ...x, pago: !x.pago } : x));
    return executar(() => api('PATCH', { id: l.id, pago: !l.pago }));
  };

  const receberCliente = (i: ItemReceber) => {
    if (i.status === 'pago' && i.manuais?.length) {
      if (!confirm(`Desfazer o recebimento manual de ${i.descricao} em ${rotuloMes(comp)}?`)) return;
      return executar(async () => { for (const l of i.manuais!) await api('DELETE', undefined, `?id=${l.id}`); }, 'Recebimento desfeito');
    }
    const valor = Math.max(0, i.previsto - i.realizado);
    return executar(() => api('POST', {
      tipo: 'entrada', categoria: CAT_MENSALIDADE, empresa_id: i.empresa_id, valor, pago: true,
      descricao: `Mensalidade ${i.descricao} — ${rotuloMes(comp)}`,
      data: comp === compHoje ? hojeISO() : (i.vencimento || `${comp}-01`),
    }), `${i.descricao}: ${fmt(valor)} recebido`);
  };

  const salvarEdicao = async () => {
    if (!editando) return;
    const corpo = { ...editando };
    if (!corpo.descricao || !corpo.valor) { setErro('Preencha descrição e valor.'); return; }
    await executar(() => corpo.id ? api('PATCH', corpo) : api('POST', corpo), corpo.id ? 'Lançamento atualizado' : 'Lançado');
    setEditando(null);
  };

  const excluir = (l: Lancamento) => {
    if (!confirm(`Excluir "${l.descricao}"? ${l.recorrente ? 'Some de todos os meses. Para parar de contar só daqui pra frente, use "Encerrar".' : ''}`)) return;
    setEditando(null);
    return executar(() => api('DELETE', undefined, `?id=${l.id}`), 'Excluído');
  };

  // Atalho: N abre o lançamento rápido
  const rapidoRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const alvo = e.target as HTMLElement;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(alvo.tagName)) return;
      if (e.key.toLowerCase() === 'n' && !e.ctrlKey && !e.metaKey) { e.preventDefault(); setAba('mes'); setTimeout(() => rapidoRef.current?.focus(), 0); }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  if (authLoading) return null;
  if (!isAdmin) return (
    <div className="min-h-screen bg-[#0B1120] flex items-center justify-center">
      <div className="text-center"><ShieldAlert size={40} className="text-red-500 mx-auto mb-3"/><p className="text-red-400 font-black uppercase tracking-widest">Acesso restrito</p></div>
    </div>
  );

  const fixos = lancamentos.filter(l => l.recorrente);

  return (
    <div className="text-white">
      <div className="max-w-6xl mx-auto pt-4 pb-16">

        {/* Cabeçalho */}
        <div className="flex items-end justify-between gap-4 flex-wrap mb-5">
          <div>
            <h1 className="text-2xl md:text-[28px] font-semibold tracking-tight flex items-center gap-2.5">
              <Wallet size={22} className="text-[#22C55E]"/> Financeiro
            </h1>
            <p className="text-slate-400 text-sm mt-1">Caixa da própria WeGrow — previsto × realizado, mês a mês</p>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center bg-white/5 border border-white/10 rounded-xl p-1">
              {([['mes', 'Mês'], ['projecao', 'Projeção'], ['fixos', 'Fixos']] as [Aba, string][]).map(([k, l]) => (
                <button key={k} onClick={() => setAba(k)}
                  className={`px-3.5 py-1.5 rounded-lg text-[13px] font-medium transition-colors ${aba === k ? 'bg-[#0F172A] border border-white/10 text-white shadow-sm' : 'text-slate-400 hover:text-white'}`}>
                  {l}
                </button>
              ))}
            </div>
            <button onClick={() => carregar()} title="Atualizar" className="p-2.5 bg-white/5 hover:bg-white/10 border border-white/10 rounded-xl transition-colors">
              <RefreshCw size={15} className={`text-slate-400 ${loading ? 'animate-spin' : ''}`}/>
            </button>
          </div>
        </div>

        {semTabela && (
          <Aviso tom="amarelo">Rode <code>supabase/migrations/20260904100000_wegrow_financeiro.sql</code> no Supabase para criar a tabela de lançamentos.</Aviso>
        )}
        {semV2 && (
          <Aviso tom="amarelo">Falta rodar <code>supabase/migrations/20261216100000_financeiro_wegrow_v2.sql</code> — sem ela, baixa mensal dos fixos e metas não salvam.</Aviso>
        )}

        {loading ? (
          <div className="flex items-center justify-center py-24"><Loader2 size={24} className="animate-spin text-slate-600"/></div>
        ) : !semTabela && (
          <>
            {aba === 'mes' && (
              <>
                {/* Navegação de mês */}
                <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
                  <div className="flex items-center gap-1">
                    <button onClick={() => setComp(c => somaMes(c, -1))} className="p-2 rounded-lg hover:bg-white/5 text-slate-400 hover:text-white transition-colors"><ChevronLeft size={18}/></button>
                    <h2 className="text-lg font-semibold capitalize w-44 text-center">{rotuloMes(comp)}</h2>
                    <button onClick={() => setComp(c => somaMes(c, 1))} className="p-2 rounded-lg hover:bg-white/5 text-slate-400 hover:text-white transition-colors"><ChevronRight size={18}/></button>
                    {comp !== compHoje && (
                      <button onClick={() => setComp(compHoje)} className="ml-1 text-xs font-medium text-slate-400 hover:text-white px-2.5 py-1 rounded-lg border border-white/10 hover:bg-white/5">Hoje</button>
                    )}
                  </div>
                  <p className="text-xs text-slate-500">Atalho: <kbd className="px-1.5 py-0.5 rounded border border-white/10 bg-white/5 text-slate-300 font-mono text-[11px]">N</kbd> novo lançamento</p>
                </div>

                <LancamentoRapido refDescricao={rapidoRef} comp={comp} compHoje={compHoje} conhecidas={descricoesConhecidas}
                  onLancar={(l) => executar(() => api('POST', l), l.recorrente ? 'Fixo criado — conta todo mês' : 'Lançado')}/>

                {/* Indicadores */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
                  <Indicador titulo="Receitas" icone={<ArrowDownLeft size={14}/>} cor="verde"
                    valor={mes.receitaRecebida} previsto={mes.receitaPrevista} rotuloReal="recebido"
                    meta={meta('receita')} rodape={mes.vencidosReceber > 0 ? <span className="text-red-400">{fmt(mes.vencidosReceber)} vencido</span> : <>{fmt(mes.aReceber)} a receber</>}/>
                  <Indicador titulo="Despesas" icone={<ArrowUpRight size={14}/>} cor="vermelho"
                    valor={mes.despesaPaga} previsto={mes.despesaPrevista} rotuloReal="pago"
                    meta={meta('despesa')} metaEhTeto rodape={mes.vencidosPagar > 0 ? <span className="text-red-400">{fmt(mes.vencidosPagar)} vencido</span> : <>{fmt(mes.aPagar)} a pagar</>}/>
                  <div className="bg-[#0F172A] border border-white/5 rounded-2xl p-4">
                    <p className="text-xs font-medium text-slate-400 flex items-center gap-1.5"><Target size={14}/> Resultado</p>
                    <p className={`text-2xl font-semibold tabular-nums mt-1.5 ${mes.resultadoPrevisto >= 0 ? 'text-white' : 'text-red-400'}`}>{fmt(mes.resultadoPrevisto)}</p>
                    <p className="text-xs text-slate-500 mt-0.5">previsto · realizado até agora <span className={mes.resultadoRealizado >= 0 ? 'text-[#22C55E]' : 'text-red-400'}>{fmt(mes.resultadoRealizado)}</span></p>
                    {meta('lucro') != null && <BarraMeta atual={mes.resultadoPrevisto} meta={meta('lucro')!} rotulo="meta de lucro"/>}
                  </div>
                  <SaldoCaixa saldo={saldoCaixa} gravado={saldoGravado != null} fimDoMes={saldoCaixa + mes.aReceber - mes.aPagar} mesAtual={comp === compHoje}
                    onSalvar={(v) => salvarMeta('saldo_caixa', v, compHoje)}/>
                </div>

                <MetasComerciais comp={comp} fechamentos={fechamentos} funil={funil} meta={meta} onSalvar={salvarMeta} onSegmento={definirSegmento}/>

                {/* A receber / A pagar */}
                <div className="grid lg:grid-cols-2 gap-4 mb-5 items-start">
                  <Lista titulo="A receber" total={mes.receitaPrevista} feito={mes.receitaRecebida} rotuloFeito="recebido" vazio="Nada a receber neste mês.">
                    {mes.receber.map(i => (
                      <LinhaReceber key={i.chave} item={i}
                        onCliente={() => receberCliente(i)}
                        onFixo={(valor) => i.lancamento && alternarFixo(i.lancamento, i.baixa, valor)}
                        onAvulso={() => i.lancamento && alternarAvulso(i.lancamento)}
                        onEditar={() => i.lancamento && setEditando(i.lancamento)}/>
                    ))}
                  </Lista>
                  <Lista titulo="A pagar" total={mes.despesaPrevista} feito={mes.despesaPaga} rotuloFeito="pago" vazio="Nenhuma despesa neste mês.">
                    {mes.pagar.map(i => (
                      <LinhaPagar key={i.chave} item={i}
                        onFixo={(valor) => i.lancamento && alternarFixo(i.lancamento, i.baixa, valor)}
                        onAvulso={() => i.lancamento && alternarAvulso(i.lancamento)}
                        onEditar={() => i.lancamento && setEditando(i.lancamento)}
                        onLancarImposto={() => setEditando({ tipo: 'saida', categoria: 'imposto', descricao: `Imposto (DAS) — ${rotuloMes(comp)}`, valor: Math.round(i.previsto * 100) / 100, data: dataNoMes(somaMes(comp, 1), 20), pago: false, recorrente: false })}/>
                    ))}
                  </Lista>
                </div>

                <div className="grid lg:grid-cols-5 gap-4">
                  <div className="lg:col-span-3">
                    <Metas comp={comp} mes={mes} meta={meta} onSalvar={salvarMeta}/>
                  </div>
                  <div className="lg:col-span-2">
                    <Historico dados={historico} atual={comp} onSelecionar={setComp}/>
                  </div>
                </div>
              </>
            )}

            {aba === 'projecao' && (
              <Projecao linhas={projecao} meses={mesesProjecao} setMeses={setMesesProjecao} saldo={saldoCaixa}
                clientesTeste={clientes.filter(c => c.estagio === 'teste')}/>
            )}

            {aba === 'fixos' && (
              <Fixos fixos={fixos} onNovo={(tipo) => setEditando({ tipo, categoria: tipo === 'saida' ? 'ferramenta' : 'servico', descricao: '', valor: 0, recorrente: true, data: `${compHoje}-01`, pago: true })}
                onEditar={setEditando}/>
            )}
          </>
        )}
      </div>

      {/* Avisos flutuantes */}
      {(aviso || erro) && (
        <div className={`fixed bottom-6 left-1/2 -translate-x-1/2 z-[60] px-4 py-2.5 rounded-xl text-sm font-medium shadow-2xl border ${erro ? 'bg-red-500 text-white border-red-600' : 'bg-[#0F172A] text-white border-white/10'}`}>
          {erro || aviso}
        </div>
      )}

      {editando && (
        <ModalLancamento valor={editando} setValor={setEditando} onSalvar={salvarEdicao} onFechar={() => setEditando(null)}
          onExcluir={editando.id ? () => excluir(editando as Lancamento) : undefined}
          onEncerrar={editando.id && editando.recorrente ? () => { setEditando(v => ({ ...v, encerrado_em: `${comp}-01` })); } : undefined}/>
      )}
    </div>
  );
}

// ───────────────────────────── Componentes ─────────────────────────────

function Aviso({ tom, children }: { tom: 'amarelo'; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2.5 bg-amber-500/10 border border-amber-500/25 rounded-xl px-4 py-3 mb-4 text-sm text-amber-300">
      <AlertTriangle size={16} className="shrink-0 mt-0.5"/> <div className="[&_code]:font-mono [&_code]:text-xs">{children}</div>
    </div>
  );
}

function LancamentoRapido({ refDescricao, comp, compHoje, conhecidas, onLancar }: {
  refDescricao: React.RefObject<HTMLInputElement | null>; comp: string; compHoje: string;
  conhecidas: Map<string, Lancamento>; onLancar: (l: Rascunho) => Promise<any> | void;
}) {
  const dataPadrao = comp === compHoje ? hojeISO() : `${comp}-01`;
  const [tipo, setTipo] = useState<'saida' | 'entrada'>('saida');
  const [descricao, setDescricao] = useState('');
  const [valor, setValor] = useState('');
  const [categoria, setCategoria] = useState('ferramenta');
  const [data, setData] = useState(dataPadrao);
  const [recorrente, setRecorrente] = useState(false);
  const [pago, setPago] = useState(true);
  useEffect(() => { setData(dataPadrao); }, [dataPadrao]);
  useEffect(() => { setPago(data <= hojeISO()); }, [data]);

  const cats = tipo === 'saida' ? CAT_SAIDA : CAT_ENTRADA;
  const escolherDescricao = (d: string) => {
    setDescricao(d);
    const l = conhecidas.get(d);
    if (l) { setTipo(l.tipo); setCategoria(l.categoria); if (!valor) setValor(String(l.valor).replace('.', ',')); }
  };
  const valorNum = parseFloat(valor.replace(/\./g, '').replace(',', '.')) || 0;
  const pode = descricao.trim().length > 0 && valorNum > 0;

  const enviar = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!pode) return;
    await onLancar({ tipo, descricao: descricao.trim(), valor: valorNum, categoria, data: recorrente ? `${data.slice(0, 7)}-01` : data, recorrente,
      pago: recorrente ? true : pago, dia_vencimento: recorrente ? Number(data.slice(8, 10)) : null });
    setDescricao(''); setValor(''); setRecorrente(false);
    refDescricao.current?.focus();
  };

  return (
    <form onSubmit={enviar} className="bg-[#0F172A] border border-white/10 rounded-2xl p-2 mb-5 flex flex-wrap xl:flex-nowrap items-center gap-1.5">
      <div className="flex items-center bg-white/5 rounded-xl p-0.5 shrink-0">
        <button type="button" onClick={() => { setTipo('saida'); setCategoria('ferramenta'); }}
          className={`px-3 py-2 rounded-lg text-xs font-semibold transition-colors ${tipo === 'saida' ? 'bg-red-500 text-white' : 'text-slate-400 hover:text-white'}`}>− Despesa</button>
        <button type="button" onClick={() => { setTipo('entrada'); setCategoria('servico'); }}
          className={`px-3 py-2 rounded-lg text-xs font-semibold transition-colors ${tipo === 'entrada' ? 'bg-[#22C55E] text-[#0B1120]' : 'text-slate-400 hover:text-white'}`}>+ Receita</button>
      </div>
      <input ref={refDescricao} list="fin-descricoes" value={descricao} onChange={e => escolherDescricao(e.target.value)}
        placeholder={tipo === 'saida' ? 'O que você pagou?' : 'O que entrou?'}
        className="flex-1 min-w-[150px] bg-transparent px-2 py-2 text-sm text-white outline-none placeholder:text-slate-500"/>
      <datalist id="fin-descricoes">{[...conhecidas.keys()].map(d => <option key={d} value={d}/>)}</datalist>
      <div className="flex items-center bg-white/5 border border-white/10 rounded-xl px-3 shrink-0">
        <span className="text-xs text-slate-500">R$</span>
        <input inputMode="decimal" value={valor} onChange={e => setValor(e.target.value.replace(/[^\d.,]/g, ''))} placeholder="0,00"
          className="w-20 bg-transparent px-1.5 py-2 text-sm text-white font-medium tabular-nums outline-none text-right"/>
      </div>
      <select value={categoria} onChange={e => setCategoria(e.target.value)} className="bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-sm text-white outline-none shrink-0">
        {cats.map(c => <option key={c} value={c}>{CAT_LABEL[c]}</option>)}
      </select>
      <input type="date" value={data} onChange={e => setData(e.target.value)} className="bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-sm text-white outline-none shrink-0 [color-scheme:dark]"/>
      <label className={`flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-medium cursor-pointer select-none shrink-0 transition-colors ${recorrente ? 'border-[#22C55E]/40 bg-[#22C55E]/10 text-[#22C55E]' : 'border-white/10 text-slate-400 hover:text-white'}`}>
        <input type="checkbox" className="hidden" checked={recorrente} onChange={e => setRecorrente(e.target.checked)}/>
        <Repeat size={13}/> Todo mês
      </label>
      {!recorrente && (
        <label className={`flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-medium cursor-pointer select-none shrink-0 transition-colors ${pago ? 'border-[#22C55E]/40 bg-[#22C55E]/10 text-[#22C55E]' : 'border-white/10 text-slate-400 hover:text-white'}`}>
          <input type="checkbox" className="hidden" checked={pago} onChange={e => setPago(e.target.checked)}/>
          <Check size={13}/> {tipo === 'saida' ? 'Já pago' : 'Já recebido'}
        </label>
      )}
      <button type="submit" disabled={!pode} className="flex items-center gap-1.5 bg-[#22C55E] hover:bg-[#16A34A] disabled:opacity-40 text-[#0B1120] px-4 py-2 rounded-xl text-sm font-semibold transition-colors shrink-0">
        <Plus size={15}/> Lançar
      </button>
    </form>
  );
}

function BarraMeta({ atual, meta, rotulo, teto }: { atual: number; meta: number; rotulo: string; teto?: boolean }) {
  const p = pct(atual, meta);
  const estourou = teto ? atual > meta : false;
  const bateu = !teto && atual >= meta;
  return (
    <div className="mt-3">
      <div className="h-1.5 bg-white/5 rounded-full overflow-hidden">
        <div className={`h-full rounded-full ${estourou ? 'bg-red-500' : bateu ? 'bg-[#22C55E]' : teto ? 'bg-amber-400' : 'bg-sky-400'}`} style={{ width: `${p}%` }}/>
      </div>
      <p className="text-[11px] text-slate-500 mt-1 flex justify-between">
        <span>{rotulo} {fmtCurto(meta)}</span>
        <span className={estourou ? 'text-red-400' : bateu ? 'text-[#22C55E]' : ''}>{estourou ? `estourou ${fmtCurto(atual - meta)}` : `${Math.round(meta > 0 ? (atual / meta) * 100 : 0)}%`}</span>
      </p>
    </div>
  );
}

function Indicador({ titulo, icone, cor, valor, previsto, rotuloReal, meta, metaEhTeto, rodape }: {
  titulo: string; icone: React.ReactNode; cor: 'verde' | 'vermelho'; valor: number; previsto: number; rotuloReal: string;
  meta: number | null; metaEhTeto?: boolean; rodape: React.ReactNode;
}) {
  const corBarra = cor === 'verde' ? 'bg-[#22C55E]' : 'bg-red-400';
  return (
    <div className="bg-[#0F172A] border border-white/5 rounded-2xl p-4">
      <p className="text-xs font-medium text-slate-400 flex items-center gap-1.5">{icone} {titulo}</p>
      <p className="text-2xl font-semibold tabular-nums mt-1.5">{fmt(valor)}</p>
      <p className="text-xs text-slate-500 mt-0.5">{rotuloReal} de {fmt(previsto)} previsto</p>
      <div className="h-1.5 bg-white/5 rounded-full overflow-hidden mt-3">
        <div className={`h-full rounded-full ${corBarra}`} style={{ width: `${pct(valor, previsto)}%` }}/>
      </div>
      <p className="text-[11px] text-slate-500 mt-1">{rodape}</p>
      {meta != null && <BarraMeta atual={previsto} meta={meta} rotulo={metaEhTeto ? 'teto' : 'meta'} teto={metaEhTeto}/>}
    </div>
  );
}

function SaldoCaixa({ saldo, gravado, fimDoMes, mesAtual, onSalvar }: { saldo: number; gravado: boolean; fimDoMes: number; mesAtual: boolean; onSalvar: (v: number) => void }) {
  const [editando, setEditando] = useState(false);
  const [v, setV] = useState('');
  return (
    <div className="bg-[#0F172A] border border-white/5 rounded-2xl p-4">
      <p className="text-xs font-medium text-slate-400 flex items-center justify-between">
        <span className="flex items-center gap-1.5"><Wallet size={14}/> Saldo em caixa hoje</span>
        {!editando && <button onClick={() => { setV(saldo ? String(saldo).replace('.', ',') : ''); setEditando(true); }} className="text-slate-500 hover:text-white"><Pencil size={13}/></button>}
      </p>
      {editando ? (
        <form onSubmit={e => { e.preventDefault(); onSalvar(parseFloat(v.replace(/\./g, '').replace(',', '.')) || 0); setEditando(false); }} className="flex gap-1.5 mt-1.5">
          <input autoFocus inputMode="decimal" value={v} onChange={e => setV(e.target.value)} placeholder="0,00"
            className="w-full bg-white/5 border border-white/10 rounded-lg px-2.5 py-1.5 text-lg font-semibold text-white tabular-nums outline-none"/>
          <button className="px-2.5 rounded-lg bg-[#22C55E] text-[#0B1120]"><Check size={15}/></button>
        </form>
      ) : (
        <p className="text-2xl font-semibold tabular-nums mt-1.5">{fmt(saldo)}</p>
      )}
      <p className="text-xs text-slate-500 mt-0.5">{gravado ? 'informado por você' : saldo ? 'valor antigo deste navegador — confirme' : 'clique no lápis para informar'}</p>
      {mesAtual && (
        <div className="mt-3 pt-3 border-t border-white/5 flex items-center justify-between text-xs">
          <span className="text-slate-400">Previsto no fim do mês</span>
          <span className={`font-semibold tabular-nums ${fimDoMes >= 0 ? 'text-white' : 'text-red-400'}`}>{fmt(fimDoMes)}</span>
        </div>
      )}
    </div>
  );
}

function Lista({ titulo, total, feito, rotuloFeito, vazio, children }: {
  titulo: string; total: number; feito: number; rotuloFeito: string; vazio: string; children: React.ReactNode;
}) {
  const itens = Array.isArray(children) ? children : [children];
  return (
    <div className="bg-[#0F172A] border border-white/5 rounded-2xl overflow-hidden">
      <div className="px-4 py-3 border-b border-white/5 flex items-center justify-between">
        <p className="text-sm font-semibold">{titulo}</p>
        <p className="text-xs text-slate-400 tabular-nums">{fmt(feito)} {rotuloFeito} <span className="text-slate-600">/</span> {fmt(total)}</p>
      </div>
      <div className="divide-y divide-white/5">
        {itens.length === 0 ? <p className="text-sm text-slate-500 text-center py-8">{vazio}</p> : children}
      </div>
    </div>
  );
}

function Selo({ status }: { status: Status }) {
  const s = STATUS_CFG[status];
  return <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-md border whitespace-nowrap ${s.cls}`}>{s.label}</span>;
}

function Marcador({ feito, onClick, titulo, desativado }: { feito: boolean; onClick?: () => void; titulo: string; desativado?: boolean }) {
  return (
    <button onClick={onClick} disabled={desativado} title={titulo}
      className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors disabled:cursor-default ${feito ? 'bg-[#22C55E] border-[#22C55E] text-[#0B1120]' : 'border-white/20 hover:border-[#22C55E] text-transparent hover:text-[#22C55E]/60'}`}>
      <Check size={13} strokeWidth={3}/>
    </button>
  );
}

function ValorEditavel({ previsto, realizado, pago, onSalvar }: { previsto: number; realizado: number; pago: boolean; onSalvar?: (v: number) => void }) {
  const [ed, setEd] = useState(false);
  const [v, setV] = useState('');
  if (ed && onSalvar) return (
    <form onSubmit={e => { e.preventDefault(); onSalvar(parseFloat(v.replace(/\./g, '').replace(',', '.')) || 0); setEd(false); }}>
      <input autoFocus inputMode="decimal" value={v} onChange={e => setV(e.target.value)} onBlur={() => setEd(false)}
        className="w-24 bg-white/5 border border-white/10 rounded-md px-2 py-1 text-sm text-right tabular-nums text-white outline-none"/>
    </form>
  );
  const diferente = pago && Math.abs(realizado - previsto) > 0.005;
  return (
    <button onClick={() => { if (onSalvar) { setV(String(pago ? realizado : previsto).replace('.', ',')); setEd(true); } }}
      title={onSalvar ? 'Clique para informar o valor real deste mês' : undefined}
      className={`text-right tabular-nums ${onSalvar ? 'hover:underline decoration-dotted underline-offset-4' : 'cursor-default'}`}>
      <span className="text-sm font-medium">{fmt(pago ? realizado : previsto)}</span>
      {diferente && <span className="block text-[10px] text-slate-500 line-through">{fmt(previsto)}</span>}
    </button>
  );
}

function LinhaReceber({ item: i, onCliente, onFixo, onAvulso, onEditar }: {
  item: ItemReceber; onCliente: () => void; onFixo: (valor?: number) => void; onAvulso: () => void; onEditar: () => void;
}) {
  const pago = i.status === 'pago';
  const asaas = i.tipo === 'cliente' && i.origem === 'asaas';
  const fatura = i.faturas?.find(f => f.invoice_url && !['RECEIVED', 'CONFIRMED', 'RECEIVED_IN_CASH'].includes(f.status || ''));
  return (
    <div className="flex items-center gap-3 px-4 py-2.5 hover:bg-white/[0.02] group">
      {asaas
        ? <Marcador feito={pago} desativado titulo={pago ? 'Recebido pelo Asaas' : 'Baixa automática quando o Asaas confirmar'}/>
        : <Marcador feito={pago} titulo={pago ? 'Desfazer' : 'Marcar como recebido'}
            onClick={i.tipo === 'cliente' ? onCliente : i.tipo === 'fixo' ? () => onFixo() : onAvulso}/>}
      <button onClick={i.tipo !== 'cliente' ? onEditar : undefined} className={`flex-1 min-w-0 text-left ${i.tipo !== 'cliente' ? '' : 'cursor-default'}`}>
        <p className={`text-sm font-medium truncate ${pago ? 'text-slate-400' : 'text-white'}`}>{i.descricao}</p>
        <p className="text-[11px] text-slate-500 truncate">
          {i.tipo === 'cliente' ? i.detalhe : CAT_LABEL[i.categoria] || i.categoria}{i.tipo === 'fixo' && ' · todo mês'}
          {i.vencimento && <> · vence {dataBR(i.vencimento)}</>}
        </p>
      </button>
      {fatura && (
        <a href={fatura.invoice_url!} target="_blank" rel="noreferrer" title="Abrir cobrança no Asaas" className="text-slate-500 hover:text-white opacity-0 group-hover:opacity-100 transition-opacity"><ExternalLink size={14}/></a>
      )}
      {i.tipo === 'cliente' && i.origem === 'manual' && pago && (
        <button onClick={onCliente} title="Desfazer recebimento" className="text-slate-500 hover:text-white opacity-0 group-hover:opacity-100 transition-opacity"><Undo2 size={14}/></button>
      )}
      <Selo status={i.status}/>
      <ValorEditavel previsto={i.previsto} realizado={i.realizado} pago={pago} onSalvar={i.tipo === 'fixo' ? (v) => onFixo(v) : undefined}/>
    </div>
  );
}

function LinhaPagar({ item: i, onFixo, onAvulso, onEditar, onLancarImposto }: {
  item: ItemPagar; onFixo: (valor?: number) => void; onAvulso: () => void; onEditar: () => void; onLancarImposto: () => void;
}) {
  const pago = i.status === 'pago';
  return (
    <div className="flex items-center gap-3 px-4 py-2.5 hover:bg-white/[0.02]">
      {i.tipo === 'imposto'
        ? <span className="w-5 h-5 rounded-md border border-dashed border-amber-500/40 shrink-0"/>
        : <Marcador feito={pago} titulo={pago ? 'Desfazer pagamento' : 'Marcar como pago'} onClick={i.tipo === 'fixo' ? () => onFixo() : onAvulso}/>}
      <button onClick={i.tipo === 'imposto' ? onLancarImposto : onEditar} className="flex-1 min-w-0 text-left">
        <p className={`text-sm font-medium truncate ${pago ? 'text-slate-400' : 'text-white'}`}>{i.descricao}</p>
        <p className="text-[11px] text-slate-500 truncate">
          {i.tipo === 'imposto' ? 'Clique para lançar a guia quando sair' : <>{CAT_LABEL[i.categoria] || i.categoria}{i.tipo === 'fixo' && ' · todo mês'}</>}
          {i.vencimento && <> · vence {dataBR(i.vencimento)}</>}
        </p>
      </button>
      <Selo status={i.status}/>
      <ValorEditavel previsto={i.previsto} realizado={i.realizado} pago={pago} onSalvar={i.tipo === 'fixo' ? (v) => onFixo(v) : undefined}/>
    </div>
  );
}

function MetaInline({ valor, dinheiro, onSalvar }: { valor: number | null; dinheiro?: boolean; onSalvar: (v: number | null) => void }) {
  const [ed, setEd] = useState(false);
  const [v, setV] = useState('');
  if (ed) return (
    <form onSubmit={e => { e.preventDefault(); const n = parseFloat(v.replace(/\./g, '').replace(',', '.')); onSalvar(v.trim() === '' || isNaN(n) ? null : n); setEd(false); }}>
      <input autoFocus inputMode="decimal" value={v} onChange={e => setV(e.target.value)} onBlur={e => e.currentTarget.form?.requestSubmit()}
        placeholder={dinheiro ? 'R$' : 'qtd'} className="w-20 bg-white/5 border border-[#22C55E]/50 rounded-md px-2 py-0.5 text-xs text-right tabular-nums text-white outline-none"/>
    </form>
  );
  return (
    <button onClick={() => { setV(valor != null ? String(valor).replace('.', ',') : ''); setEd(true); }} title="Definir meta (vazio remove)"
      className={`text-xs tabular-nums rounded-md px-1.5 py-0.5 transition-colors ${valor != null ? 'text-slate-300 hover:bg-white/5' : 'text-slate-500 border border-dashed border-white/15 hover:text-white'}`}>
      {valor != null ? (dinheiro ? fmtCurto(valor) : valor) : 'meta'}
    </button>
  );
}

function Progresso({ atual, meta }: { atual: number; meta: number | null }) {
  if (meta == null || meta <= 0) return <div className="h-1.5 bg-white/5 rounded-full"/>;
  const bateu = atual >= meta;
  return (
    <div className="h-1.5 bg-white/5 rounded-full overflow-hidden">
      <div className={`h-full rounded-full ${bateu ? 'bg-[#22C55E]' : 'bg-sky-400'}`} style={{ width: `${pct(atual, meta)}%` }}/>
    </div>
  );
}

function MetasComerciais({ comp, fechamentos, funil, meta, onSalvar, onSegmento }: {
  comp: string; fechamentos: Fechamento[]; funil: Record<string, number>;
  meta: (c: string) => number | null; onSalvar: (c: string, v: number | null) => void; onSegmento: (id: string, seg: string) => void;
}) {
  const doMes = fechamentos.filter(f => f.cliente_desde.slice(0, 7) === comp).sort((a, b) => a.cliente_desde.localeCompare(b.cliente_desde));
  const ano = comp.slice(0, 4);
  const doAno = fechamentos.filter(f => f.cliente_desde.slice(0, 4) === ano && f.cliente_desde.slice(0, 7) <= comp);
  const linhas = SEGMENTOS.map(seg => {
    const f = doMes.filter(x => x.segmento === seg);
    return {
      seg, qtd: f.length, mrr: f.reduce((s, x) => s + x.valor_mensal, 0),
      metaQtd: meta(`novos:${seg}`), metaMrr: meta(`mrr_novo:${seg}`), funil: funil[seg] || 0,
      anoQtd: doAno.filter(x => x.segmento === seg).length,
    };
  }).filter(l => l.qtd || l.metaQtd != null || l.metaMrr != null || l.funil || l.seg === 'emissora' || l.seg === 'fabrica');
  const semSeg = doMes.filter(f => !f.segmento);
  const totQtd = doMes.length, totMrr = doMes.reduce((s, x) => s + x.valor_mensal, 0);
  const metaTotQtd = linhas.reduce((s, l) => s + (l.metaQtd || 0), 0);
  const metaTotMrr = linhas.reduce((s, l) => s + (l.metaMrr || 0), 0);

  return (
    <div className="bg-[#0F172A] border border-white/5 rounded-2xl overflow-hidden mb-5">
      <div className="px-5 py-4 border-b border-white/5 flex items-start justify-between gap-4 flex-wrap">
        <div>
          <p className="text-sm font-semibold flex items-center gap-1.5"><Target size={15} className="text-[#22C55E]"/> Metas comerciais — clientes novos</p>
          <p className="text-xs text-slate-500 mt-0.5">Quantos clientes fechar por segmento em <span className="capitalize">{rotuloMes(comp)}</span> e quanto de MRR novo eles trazem. Clique em “meta” para definir; vale deste mês em diante.</p>
        </div>
        <div className="flex gap-6 text-right">
          <div>
            <p className="text-[11px] text-slate-500">Fechados no mês</p>
            <p className="text-xl font-semibold tabular-nums">{totQtd}{metaTotQtd > 0 && <span className="text-sm text-slate-500"> / {metaTotQtd}</span>}</p>
          </div>
          <div>
            <p className="text-[11px] text-slate-500">MRR novo</p>
            <p className="text-xl font-semibold tabular-nums text-[#22C55E]">+{fmtCurto(totMrr)}{metaTotMrr > 0 && <span className="text-sm text-slate-500"> / {fmtCurto(metaTotMrr)}</span>}</p>
          </div>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-xs text-slate-400 border-b border-white/5">
              <th className="text-left font-medium px-5 py-2.5">Segmento</th>
              <th className="text-left font-medium px-3 py-2.5 w-[28%]">Clientes novos</th>
              <th className="text-left font-medium px-3 py-2.5 w-[28%]">MRR novo</th>
              <th className="text-right font-medium px-3 py-2.5">No funil</th>
              <th className="text-right font-medium px-5 py-2.5">No ano</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {linhas.map(l => (
              <tr key={l.seg} className="hover:bg-white/[0.02]">
                <td className="px-5 py-3 font-medium whitespace-nowrap">{SEGMENTO_LABEL[l.seg]}</td>
                <td className="px-3 py-3">
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="tabular-nums font-semibold">{l.qtd}<span className="text-slate-500 font-normal"> {l.qtd === 1 ? 'cliente' : 'clientes'}</span></span>
                    <MetaInline valor={l.metaQtd} onSalvar={v => onSalvar(`novos:${l.seg}`, v)}/>
                  </div>
                  <Progresso atual={l.qtd} meta={l.metaQtd}/>
                </td>
                <td className="px-3 py-3">
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="tabular-nums font-semibold">+{fmtCurto(l.mrr)}</span>
                    <MetaInline valor={l.metaMrr} dinheiro onSalvar={v => onSalvar(`mrr_novo:${l.seg}`, v)}/>
                  </div>
                  <Progresso atual={l.mrr} meta={l.metaMrr}/>
                </td>
                <td className="px-3 py-3 text-right tabular-nums text-slate-300">{l.funil || '—'}</td>
                <td className="px-5 py-3 text-right tabular-nums text-slate-300">{l.anoQtd || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="px-5 py-3 border-t border-white/5 flex items-center gap-2 flex-wrap text-xs">
        <span className="text-slate-500">Fechados em <span className="capitalize">{rotuloMes(comp, true)}</span>:</span>
        {doMes.length === 0 && <span className="text-slate-500">nenhum ainda</span>}
        {doMes.map(f => (
          <span key={f.empresa_id} className={`inline-flex items-center gap-1.5 pl-2.5 pr-1 py-1 rounded-lg border ${f.segmento ? 'border-white/10 bg-white/[0.03]' : 'border-amber-500/30 bg-amber-500/10'}`}>
            <span className="font-medium text-white">{f.nome}</span>
            <span className="text-slate-500">{dataBR(f.cliente_desde)}</span>
            {f.valor_mensal > 0 && <span className="text-[#22C55E] tabular-nums">+{fmtCurto(f.valor_mensal)}</span>}
            <select value={f.segmento || ''} onChange={e => onSegmento(f.empresa_id, e.target.value)}
              className="bg-transparent text-slate-400 outline-none text-xs rounded px-1 hover:bg-white/5 cursor-pointer">
              <option value="">sem segmento</option>
              {SEGMENTOS.map(s => <option key={s} value={s}>{SEGMENTO_LABEL[s]}</option>)}
            </select>
          </span>
        ))}
        {semSeg.length > 0 && <span className="text-amber-400">— defina o segmento para contar na meta</span>}
      </div>
    </div>
  );
}

function CampoMeta({ rotulo, ajuda, valor, onSalvar }: { rotulo: string; ajuda: string; valor: number | null; onSalvar: (v: number | null) => void }) {
  const [ed, setEd] = useState(false);
  const [v, setV] = useState('');
  return (
    <div className="flex items-center justify-between gap-3 py-2">
      <div className="min-w-0">
        <p className="text-sm font-medium">{rotulo}</p>
        <p className="text-[11px] text-slate-500">{ajuda}</p>
      </div>
      {ed ? (
        <form onSubmit={e => { e.preventDefault(); const n = parseFloat(v.replace(/\./g, '').replace(',', '.')); onSalvar(v.trim() === '' ? null : (isNaN(n) ? null : n)); setEd(false); }} className="flex gap-1">
          <input autoFocus inputMode="decimal" value={v} onChange={e => setV(e.target.value)} placeholder="vazio = sem meta"
            className="w-32 bg-white/5 border border-white/10 rounded-lg px-2.5 py-1.5 text-sm text-right tabular-nums text-white outline-none"/>
          <button className="px-2 rounded-lg bg-[#22C55E] text-[#0B1120]"><Check size={14}/></button>
          <button type="button" onClick={() => setEd(false)} className="px-2 rounded-lg bg-white/5 text-slate-400"><X size={14}/></button>
        </form>
      ) : (
        <button onClick={() => { setV(valor != null ? String(valor).replace('.', ',') : ''); setEd(true); }}
          className={`text-sm tabular-nums px-2.5 py-1.5 rounded-lg border transition-colors ${valor != null ? 'border-white/10 text-white hover:bg-white/5' : 'border-dashed border-white/15 text-slate-500 hover:text-white'}`}>
          {valor != null ? fmt(valor) : '+ definir'}
        </button>
      )}
    </div>
  );
}

function Metas({ comp, mes, meta, onSalvar }: {
  comp: string; mes: ReturnType<typeof calcularMes>; meta: (c: string) => number | null; onSalvar: (c: string, v: number | null) => void;
}) {
  const categorias = Array.from(new Set([...Object.keys(mes.porCategoria), ...CAT_SAIDA.filter(c => meta(`orc:${c}`) != null)]))
    .sort((a, b) => (mes.porCategoria[b]?.previsto || 0) - (mes.porCategoria[a]?.previsto || 0));
  const [addCat, setAddCat] = useState(false);
  return (
    <div className="bg-[#0F172A] border border-white/5 rounded-2xl p-5 h-full">
      <div className="flex items-center justify-between mb-1">
        <p className="text-sm font-semibold flex items-center gap-1.5"><Target size={15} className="text-[#22C55E]"/> Metas financeiras e orçamento</p>
        <p className="text-[11px] text-slate-500">valem de <span className="capitalize">{rotuloMes(comp)}</span> em diante</p>
      </div>
      <div className="divide-y divide-white/5">
        <CampoMeta rotulo="Faturamento do mês" ajuda={`previsto ${fmt(mes.receitaPrevista)} · recebido ${fmt(mes.receitaRecebida)}`} valor={meta('receita')} onSalvar={v => onSalvar('receita', v)}/>
        <CampoMeta rotulo="MRR" ajuda={`hoje ${fmt(mes.mrr)} em mensalidades de clientes`} valor={meta('mrr')} onSalvar={v => onSalvar('mrr', v)}/>
        <CampoMeta rotulo="Teto de despesas" ajuda={`previsto ${fmt(mes.despesaPrevista)} com imposto`} valor={meta('despesa')} onSalvar={v => onSalvar('despesa', v)}/>
        <CampoMeta rotulo="Lucro do mês" ajuda={`previsto ${fmt(mes.resultadoPrevisto)}`} valor={meta('lucro')} onSalvar={v => onSalvar('lucro', v)}/>
      </div>
      {meta('mrr') != null && <BarraMeta atual={mes.mrr} meta={meta('mrr')!} rotulo="MRR: meta"/>}

      <div className="mt-5">
        <div className="flex items-center justify-between mb-2">
          <p className="text-xs font-medium text-slate-400">Orçamento por categoria</p>
          <button onClick={() => setAddCat(v => !v)} className="text-[11px] text-slate-500 hover:text-white">{addCat ? 'fechar' : '+ categoria'}</button>
        </div>
        {addCat && (
          <div className="flex flex-wrap gap-1.5 mb-3">
            {CAT_SAIDA.filter(c => !categorias.includes(c)).map(c => (
              <button key={c} onClick={() => { const v = prompt(`Orçamento mensal para ${CAT_LABEL[c]} (R$):`); const n = parseFloat((v || '').replace(/\./g, '').replace(',', '.')); if (!isNaN(n)) onSalvar(`orc:${c}`, n); setAddCat(false); }}
                className="text-xs px-2.5 py-1 rounded-lg border border-white/10 text-slate-300 hover:bg-white/5">{CAT_LABEL[c]}</button>
            ))}
          </div>
        )}
        <div className="space-y-2.5">
          {categorias.map(c => {
            const gasto = mes.porCategoria[c]?.previsto || 0;
            const orc = meta(`orc:${c}`);
            const estourou = orc != null && gasto > orc;
            return (
              <div key={c}>
                <div className="flex items-center justify-between text-xs mb-1">
                  <span className="text-slate-300">{CAT_LABEL[c] || c}</span>
                  <span className="tabular-nums text-slate-400">
                    <span className={estourou ? 'text-red-400 font-semibold' : 'text-white'}>{fmt(gasto)}</span>
                    <button onClick={() => { const v = prompt(`Orçamento mensal para ${CAT_LABEL[c] || c} (R$). Vazio remove:`, orc != null ? String(orc) : ''); if (v === null) return; const n = parseFloat(v.replace(/\./g, '').replace(',', '.')); onSalvar(`orc:${c}`, v.trim() === '' || isNaN(n) ? null : n); }}
                      className="ml-1 hover:text-white">/ {orc != null ? fmt(orc) : 'sem orçamento'}</button>
                  </span>
                </div>
                <div className="h-1.5 bg-white/5 rounded-full overflow-hidden">
                  <div className={`h-full rounded-full ${estourou ? 'bg-red-500' : orc != null ? 'bg-[#22C55E]' : 'bg-slate-500'}`} style={{ width: `${orc != null ? pct(gasto, orc) : 100}%`, opacity: orc != null ? 1 : 0.35 }}/>
                </div>
              </div>
            );
          })}
          {categorias.length === 0 && <p className="text-xs text-slate-500">Sem despesas neste mês.</p>}
        </div>
      </div>
    </div>
  );
}

function Historico({ dados, atual, onSelecionar }: { dados: { comp: string; label: string; recebido: number; pago: number; previstoR: number; previstoD: number }[]; atual: string; onSelecionar: (c: string) => void }) {
  const max = Math.max(1, ...dados.flatMap(d => [d.recebido, d.pago, d.previstoR, d.previstoD]));
  return (
    <div className="bg-[#0F172A] border border-white/5 rounded-2xl p-5 h-full">
      <p className="text-sm font-semibold flex items-center gap-1.5"><CalendarDays size={15} className="text-slate-400"/> Últimos 6 meses</p>
      <p className="text-[11px] text-slate-500 mb-4">
        <span className="inline-block w-2 h-2 rounded-sm bg-[#22C55E] mr-1"/>recebido
        <span className="inline-block w-2 h-2 rounded-sm bg-red-400 ml-3 mr-1"/>pago
        <span className="inline-block w-2 h-2 rounded-sm border border-dashed border-slate-500 ml-3 mr-1"/>previsto
      </p>
      <div className="flex items-end justify-between gap-2 h-40">
        {dados.map(d => (
          <button key={d.comp} onClick={() => onSelecionar(d.comp)} className="flex-1 flex flex-col items-center gap-1.5 group h-full">
            <div className="flex-1 w-full flex items-end justify-center gap-1">
              {[{ real: d.recebido, prev: d.previstoR, cor: 'bg-[#22C55E]' }, { real: d.pago, prev: d.previstoD, cor: 'bg-red-400' }].map((b, k) => (
                <div key={k} className="relative w-1/3 max-w-[14px] h-full flex items-end">
                  <div className="absolute bottom-0 w-full rounded-t border border-dashed border-slate-500/50" style={{ height: `${(b.prev / max) * 100}%` }}/>
                  <div className={`relative w-full rounded-t ${b.cor}`} style={{ height: `${(b.real / max) * 100}%` }}/>
                </div>
              ))}
            </div>
            <span className={`text-[11px] ${d.comp === atual ? 'text-white font-semibold' : 'text-slate-500 group-hover:text-white'}`}>{d.label}</span>
          </button>
        ))}
      </div>
      <div className="mt-4 pt-3 border-t border-white/5 grid grid-cols-2 gap-2 text-xs">
        <div><p className="text-slate-500">Recebido 6m</p><p className="font-semibold tabular-nums text-[#22C55E]">{fmt(dados.reduce((s, d) => s + d.recebido, 0))}</p></div>
        <div><p className="text-slate-500">Pago 6m</p><p className="font-semibold tabular-nums text-red-400">{fmt(dados.reduce((s, d) => s + d.pago, 0))}</p></div>
      </div>
    </div>
  );
}

function Projecao({ linhas, meses, setMeses, saldo, clientesTeste }: {
  linhas: ReturnType<typeof projetar>; meses: number; setMeses: (n: number) => void; saldo: number; clientesTeste: Cliente[];
}) {
  const potencial = clientesTeste.reduce((s, c) => s + c.valor_mensal, 0);
  return (
    <div className="bg-[#0F172A] border border-white/5 rounded-2xl overflow-hidden">
      <div className="p-5 border-b border-white/5 flex items-start justify-between gap-3 flex-wrap">
        <div>
          <p className="text-sm font-semibold">Caixa projetado e distribuição de lucro</p>
          <p className="text-xs text-slate-500 mt-1 max-w-2xl">Mensalidades + fixos + avulsos já lançados − despesas − imposto (6%). Do lucro: 2/3 fica em caixa, 1/3 é dividido 60/40 entre os sócios. Parte do saldo em caixa informado ({fmt(saldo)}); no mês atual soma só o que ainda falta receber e pagar.</p>
        </div>
        <div className="flex items-center gap-1 bg-white/5 border border-white/10 rounded-lg p-1">
          {[3, 6, 12, 24].map(n => (
            <button key={n} onClick={() => setMeses(n)} className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${meses === n ? 'bg-[#22C55E] text-[#0B1120]' : 'text-slate-400 hover:text-white'}`}>{n}m</button>
          ))}
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-white/5 text-xs text-slate-400">
              {['Mês', 'Entradas', 'Imposto', 'Saídas', 'Lucro', 'Caixa (2/3)', 'Willian', 'Heitor', 'Caixa acumulado'].map((h, k) => (
                <th key={h} className={`p-3 font-medium ${k === 0 ? 'text-left' : 'text-right'}`}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5 tabular-nums">
            {linhas.map(m => (
              <tr key={m.comp} className="hover:bg-white/[0.02]">
                <td className="p-3 font-medium capitalize">{m.label}</td>
                <td className="p-3 text-right text-[#22C55E]">{fmt(m.entradas)}</td>
                <td className="p-3 text-right text-amber-400">{fmt(m.imposto)}</td>
                <td className="p-3 text-right text-red-400">{fmt(m.saidas)}</td>
                <td className={`p-3 text-right font-semibold ${m.lucro >= 0 ? 'text-white' : 'text-red-400'}`}>{fmt(m.lucro)}</td>
                <td className="p-3 text-right text-slate-300">{fmt(m.caixa)}</td>
                <td className="p-3 text-right text-slate-300">{fmt(m.willian)}</td>
                <td className="p-3 text-right text-slate-300">{fmt(m.heitor)}</td>
                <td className={`p-3 text-right font-semibold ${m.acumulado >= 0 ? 'text-[#22C55E]' : 'text-red-400'}`}>{fmt(m.acumulado)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {clientesTeste.length > 0 && (
        <p className="px-5 py-3 text-xs text-slate-500 border-t border-white/5">
          {clientesTeste.length} empresa(s) em teste fora da projeção ({clientesTeste.map(c => c.nome).join(', ')}).
          {potencial > 0 && <> Se todas converterem: <span className="text-amber-400 font-semibold">+{fmt(potencial)}/mês</span>.</>}
        </p>
      )}
    </div>
  );
}

function Fixos({ fixos, onNovo, onEditar }: { fixos: Lancamento[]; onNovo: (t: 'entrada' | 'saida') => void; onEditar: (l: Lancamento) => void }) {
  const ativos = fixos.filter(l => !l.encerrado_em);
  const encerrados = fixos.filter(l => l.encerrado_em);
  const total = (t: string) => ativos.filter(l => l.tipo === t).reduce((s, l) => s + l.valor, 0);
  const Linha = ({ l }: { l: Lancamento }) => (
    <button onClick={() => onEditar(l)} className="w-full flex items-center gap-3 px-4 py-3 hover:bg-white/[0.02] text-left">
      <span className={`w-1.5 h-8 rounded-full shrink-0 ${l.tipo === 'entrada' ? 'bg-[#22C55E]' : 'bg-red-400'}`}/>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium truncate">{l.descricao}</p>
        <p className="text-[11px] text-slate-500">{CAT_LABEL[l.categoria] || l.categoria} · {l.dia_vencimento ? `vence dia ${l.dia_vencimento}` : 'sem dia de vencimento'} · desde {rotuloMes(l.data.slice(0, 7), true)}{l.encerrado_em && ` · encerrado em ${rotuloMes(l.encerrado_em.slice(0, 7), true)}`}</p>
      </div>
      <span className={`text-sm font-medium tabular-nums ${l.tipo === 'entrada' ? 'text-[#22C55E]' : 'text-white'}`}>{l.tipo === 'entrada' ? '+' : '−'}{fmt(l.valor)}</span>
      <Pencil size={13} className="text-slate-500"/>
    </button>
  );
  return (
    <div className="bg-[#0F172A] border border-white/5 rounded-2xl overflow-hidden">
      <div className="p-5 border-b border-white/5 flex items-center justify-between gap-3 flex-wrap">
        <div>
          <p className="text-sm font-semibold">Receitas e despesas fixas</p>
          <p className="text-xs text-slate-500 mt-1">Entram sozinhas em todo mês. Cada mês você só marca se pagou (e o valor real, se mudou).</p>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-slate-400 tabular-nums mr-2">−{fmt(total('saida'))} / mês</span>
          <button onClick={() => onNovo('saida')} className="flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-xl border border-white/10 hover:bg-white/5"><Plus size={13}/> Despesa fixa</button>
          <button onClick={() => onNovo('entrada')} className="flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-xl border border-white/10 hover:bg-white/5"><Plus size={13}/> Receita fixa</button>
        </div>
      </div>
      <div className="divide-y divide-white/5">
        {ativos.map(l => <Linha key={l.id} l={l}/>)}
        {ativos.length === 0 && <p className="text-sm text-slate-500 text-center py-8">Nenhum fixo ativo.</p>}
      </div>
      {encerrados.length > 0 && (
        <>
          <p className="px-5 pt-4 pb-1 text-xs font-medium text-slate-500 border-t border-white/5">Encerrados</p>
          <div className="divide-y divide-white/5 opacity-60">{encerrados.map(l => <Linha key={l.id} l={l}/>)}</div>
        </>
      )}
    </div>
  );
}

function ModalLancamento({ valor: e, setValor, onSalvar, onFechar, onExcluir, onEncerrar }: {
  valor: Rascunho; setValor: React.Dispatch<React.SetStateAction<Rascunho | null>>;
  onSalvar: () => void; onFechar: () => void; onExcluir?: () => void; onEncerrar?: () => void;
}) {
  const set = (p: Rascunho) => setValor(v => ({ ...v, ...p }));
  const cats = e.tipo === 'entrada' ? CAT_ENTRADA : CAT_SAIDA;
  const campo = 'w-full bg-white/5 border border-white/10 rounded-xl px-3.5 py-2.5 text-white text-sm outline-none focus:border-[#22C55E] transition-colors';
  const rotulo = 'text-xs font-medium text-slate-400 mb-1.5 block';
  return (
    <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4" onClick={onFechar}>
      <div className="bg-[#0F172A] border border-white/10 rounded-2xl w-full max-w-md shadow-2xl flex flex-col max-h-[90vh]" onClick={ev => ev.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <h2 className="font-semibold">{e.id ? 'Editar lançamento' : e.recorrente ? 'Novo fixo' : 'Novo lançamento'}</h2>
          <button onClick={onFechar} className="text-slate-500 hover:text-white"><X size={18}/></button>
        </div>
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          <div className="flex items-center bg-white/5 rounded-xl p-0.5">
            <button onClick={() => set({ tipo: 'saida', categoria: 'outro' })} className={`flex-1 py-2 rounded-lg text-xs font-semibold ${e.tipo === 'saida' ? 'bg-red-500 text-white' : 'text-slate-400'}`}>Despesa</button>
            <button onClick={() => set({ tipo: 'entrada', categoria: 'outro' })} className={`flex-1 py-2 rounded-lg text-xs font-semibold ${e.tipo === 'entrada' ? 'bg-[#22C55E] text-[#0B1120]' : 'text-slate-400'}`}>Receita</button>
          </div>
          <div><label className={rotulo}>Descrição</label><input autoFocus value={e.descricao || ''} onChange={ev => set({ descricao: ev.target.value })} className={campo}/></div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className={rotulo}>Valor (R$)</label><input type="number" step="0.01" min="0" value={e.valor ?? ''} onChange={ev => set({ valor: parseFloat(ev.target.value) || 0 })} className={campo}/></div>
            <div><label className={rotulo}>Categoria</label>
              <select value={e.categoria || 'outro'} onChange={ev => set({ categoria: ev.target.value })} className={campo}>
                {cats.map(c => <option key={c} value={c}>{CAT_LABEL[c]}</option>)}
              </select>
            </div>
          </div>
          {e.recorrente ? (
            <div className="grid grid-cols-2 gap-3">
              <div><label className={rotulo}>Dia de vencimento</label><input type="number" min="1" max="31" value={e.dia_vencimento ?? ''} onChange={ev => set({ dia_vencimento: ev.target.value ? Math.min(31, Math.max(1, parseInt(ev.target.value))) : null })} placeholder="ex: 10" className={campo}/></div>
              <div><label className={rotulo}>Começa em</label><input type="month" value={(e.data || '').slice(0, 7)} onChange={ev => set({ data: `${ev.target.value}-01` })} className={`${campo} [color-scheme:dark]`}/></div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <div><label className={rotulo}>Data</label><input type="date" value={e.data || ''} onChange={ev => set({ data: ev.target.value })} className={`${campo} [color-scheme:dark]`}/></div>
              <label className="flex items-end gap-2 pb-2.5 cursor-pointer">
                <input type="checkbox" checked={e.pago ?? true} onChange={ev => set({ pago: ev.target.checked })} className="w-4 h-4 accent-[#22C55E]"/>
                <span className="text-sm text-slate-300">{e.tipo === 'entrada' ? 'Já recebido' : 'Já pago'}</span>
              </label>
            </div>
          )}
          {e.recorrente && e.encerrado_em && (
            <p className="text-xs text-amber-400 flex items-center justify-between">Para de contar a partir de {rotuloMes(e.encerrado_em.slice(0, 7))}.
              <button onClick={() => set({ encerrado_em: null })} className="underline">reativar</button></p>
          )}
          <div><label className={rotulo}>Observação</label><textarea value={e.observacao || ''} onChange={ev => set({ observacao: ev.target.value })} rows={2} className={`${campo} resize-none`}/></div>
        </div>
        <div className="px-5 py-4 border-t border-white/10 flex items-center gap-2">
          {onExcluir && <button onClick={onExcluir} title="Excluir" className="p-2.5 rounded-xl bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 text-red-400"><Trash2 size={15}/></button>}
          {onEncerrar && !e.encerrado_em && <button onClick={onEncerrar} className="px-3 py-2.5 rounded-xl text-xs font-semibold border border-white/10 text-slate-300 hover:bg-white/5">Encerrar a partir deste mês</button>}
          <div className="flex-1"/>
          <button onClick={onFechar} className="px-4 py-2.5 rounded-xl text-sm font-medium bg-white/5 text-slate-300 hover:bg-white/10">Cancelar</button>
          <button onClick={onSalvar} disabled={!e.descricao || !e.valor} className="px-4 py-2.5 rounded-xl text-sm font-semibold bg-[#22C55E] text-[#0B1120] hover:bg-[#16A34A] disabled:opacity-50 flex items-center gap-1.5"><Save size={14}/> Salvar</button>
        </div>
      </div>
    </div>
  );
}
