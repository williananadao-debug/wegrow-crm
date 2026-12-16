"use client";
import { useState, useEffect, useMemo, useCallback } from 'react';
import { Loader2, Activity, Receipt, Search, X, Filter, FileText, FileCode2, Copy, Check, TrendingUp, TrendingDown, Plus, History, ListChecks, PenLine, Trash2, Wrench, Gift } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { abrirArquivo } from '@/lib/arquivoPrivado';
import { usePulseAccess } from '../usePulseAccess';
import { ServicoConfig, ehMateriaPrima } from '../shared';
import dynamic from 'next/dynamic';
import { motivoRecusaNf, STATUS_NF_FALHA, ehNfComplementar } from '@/lib/fiscalMotivo';

// Modais só carregam quando abertos — o LancarNotaFiscalModal puxa parser de XML, matching
// de produto etc., e estava tudo no bundle inicial da página (pior rota no Speed Insights).
const RevisarItensNotaModal = dynamic(() => import('@/components/RevisarItensNotaModal'), { ssr: false });
const LancarNotaFiscalModal = dynamic(() => import('@/components/LancarNotaFiscalModal'), { ssr: false });
const RemessaConsertoModal = dynamic(() => import('./RemessaConsertoModal'), { ssr: false });
const VerNotaFiscalModal = dynamic(() => import('@/components/VerNotaFiscalModal'), { ssr: false });

const NOTAS_COLUNAS = 'id, ref_focus_nfe, chave_nf_referenciada, tipo, chave_acesso, numero, serie, cnpj_participante, nome_participante, valor_total, status, xml_url, danfe_url, data_emissao, origem, observacao, itens_status, created_at';
// Renderizar 1000 linhas de uma vez travava a pintura e a interação; mostra em lotes.
const LOTE_RENDER = 60;

type NotaFiscal = {
  id: number; tipo: 'entrada' | 'saida'; chave_acesso: string | null;
  numero: string | null; serie: string | null;
  cnpj_participante: string | null; nome_participante: string | null;
  valor_total: number | null; status: string;
  xml_url: string | null; danfe_url: string | null;
  data_emissao: string | null; origem: string; observacao: string | null;
  itens_status: 'sem_itens' | 'pendente_revisao' | 'processado';
  created_at: string;
  ref_focus_nfe?: string | null;
  chave_nf_referenciada?: string | null;
};

const STATUS_LABEL: Record<string, { label: string; cor: string }> = {
  autorizada: { label: 'Autorizada', cor: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20' },
  pendente:   { label: 'Pendente',   cor: 'text-amber-400 bg-amber-500/10 border-amber-500/20' },
  cancelada:  { label: 'Cancelada',  cor: 'text-slate-400 bg-white/5 border-white/10' },
  rejeitada:  { label: 'Rejeitada',  cor: 'text-red-400 bg-red-500/10 border-red-500/20' },
  // Status gravados pela emissão própria (emitir-nf1/nf2 + webhook do Focus NFe).
  erro_autorizacao: { label: 'Recusada', cor: 'text-red-400 bg-red-500/10 border-red-500/20' },
  denegada:   { label: 'Denegada',   cor: 'text-red-400 bg-red-500/10 border-red-500/20' },
  processando: { label: 'Processando', cor: 'text-amber-400 bg-amber-500/10 border-amber-500/20' },
  processando_autorizacao: { label: 'Processando', cor: 'text-amber-400 bg-amber-500/10 border-amber-500/20' },
};

// A origem explica pro usuário por que a nota apareceu sozinha na tela — nota capturada
// pelo Focus NFe chega sem ninguém digitar nada (MD-e), a manual veio da foto lida no
// Estoque. Sem isso o cliente estranha ver nota que ele não lançou.
const ORIGEM_LABEL: Record<string, string> = {
  manifestacao_focus_nfe: 'Capturada automática',
  emissao_focus_nfe: 'Emitida pelo sistema',
  // Pega nota de saída autorizada no Focus NFe independente de quem emitiu — pela nossa
  // integração (futuro botão de emissão) ou direto no painel do Focus NFe pela própria
  // empresa. "emissao_focus_nfe" acima fica reservado pra quando for certeza que foi a
  // nossa própria chamada de API que criou a nota.
  focus_nfe_emitida: 'Emitida (Focus NFe)',
  manual: 'Lançada na mão',
  emissao_wegrow: 'Emitida pelo sistema',
};

const PERIODOS = [
  { id: '30d', label: '30 dias' }, { id: '90d', label: '90 dias' }, { id: '12m', label: '12 meses' }, { id: 'tudo', label: 'Tudo' },
] as const;

const DIAS_PERIODO: Record<string, number> = { '30d': 30, '90d': 90, '12m': 365 };

const formatCnpj = (v: string | null) => {
  const d = (v || '').replace(/\D/g, '');
  if (d.length !== 14) return v || '';
  return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
};

// Número/série da NF: usa o que veio gravado; notas capturadas automaticamente às vezes chegam
// sem `numero`, mas ele está dentro da chave de acesso de 44 dígitos (posições 23-25 = série,
// 26-34 = número).
function numeroSerieDaNota(n: { numero: string | null; serie: string | null; chave_acesso: string | null }): { numero: string; serie: string | null } | null {
  if (n.numero) return { numero: n.numero, serie: n.serie };
  const c = (n.chave_acesso || '').replace(/\D/g, '');
  if (c.length !== 44) return null;
  return { numero: String(parseInt(c.slice(25, 34), 10)), serie: String(parseInt(c.slice(22, 25), 10)) };
}

export default function FiscalPage() {
  const { authLoading, temPulse, perfil, isLideranca, user, temCRM } = usePulseAccess();
  const isDiretor = perfil?.cargo === 'diretor';

  // Cancelar NF-e emitida pelo sistema — só diretoria (a rota também confere o cargo).
  const [cancelarAlvo, setCancelarAlvo] = useState<NotaFiscal | null>(null);
  const [justificativa, setJustificativa] = useState('');
  const [cancelando, setCancelando] = useState(false);
  const [cancelarErro, setCancelarErro] = useState<string | null>(null);
  const confirmarCancelamentoNf = async () => {
    if (!cancelarAlvo) return;
    setCancelando(true); setCancelarErro(null);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error('Sessão expirada.');
      const res = await fetch('/api/pulse/fiscal/cancelar-nf', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ notaId: cancelarAlvo.id, justificativa }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || `Erro ${res.status}`);
      setCancelarAlvo(null); setJustificativa('');
      carregar();
    } catch (e) { setCancelarErro(e instanceof Error ? e.message : 'Erro ao cancelar.'); }
    finally { setCancelando(false); }
  };

  // NF complementar de valor (finalidade 2) — só diretoria (a rota também confere o cargo).
  // Leva só a diferença e referencia a chave da nota original; mesmo CFOP/NCM dela.
  const [complementarAlvo, setComplementarAlvo] = useState<NotaFiscal | null>(null);
  const [compValor, setCompValor] = useState('');
  const [compMotivo, setCompMotivo] = useState('');
  const [compCfop, setCompCfop] = useState('');
  const [compNcm, setCompNcm] = useState('');
  const [compEnviando, setCompEnviando] = useState(false);
  const [compErro, setCompErro] = useState<string | null>(null);
  const abrirComplementar = (n: NotaFiscal) => {
    // NCM: se os produtos de venda do catálogo tiverem um NCM só (caso da Trailer Travel), já vem preenchido.
    const ncms = Array.from(new Set(servicos.filter(sv => !ehMateriaPrima(sv)).map(sv => (sv.ncm || '').replace(/\D/g, '')).filter(x => x.length === 8)));
    setComplementarAlvo(n); setCompValor(''); setCompMotivo(''); setCompErro(null);
    setCompCfop(n.chave_nf_referenciada ? '5116' : '5922');
    setCompNcm(ncms.length === 1 ? ncms[0] : '');
  };
  const confirmarComplementar = async () => {
    if (!complementarAlvo) return;
    setCompEnviando(true); setCompErro(null);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error('Sessão expirada.');
      const res = await fetch('/api/pulse/fiscal/emitir-complementar', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ notaId: complementarAlvo.id, valor: Number(compValor.replace(/\./g, '').replace(',', '.')), motivo: compMotivo, cfop: compCfop, ncm: compNcm }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || `Erro ${res.status}`);
      setComplementarAlvo(null);
      carregar();
      setTimeout(carregar, 5000); // resultado da SEFAZ chega pelo webhook em alguns segundos
    } catch (e) { setCompErro(e instanceof Error ? e.message : 'Erro ao emitir.'); }
    finally { setCompEnviando(false); }
  };

  // Alíquota efetiva do Simples (crédito de ICMS na CSOSN 101) — muda todo mês; diretor atualiza.
  const [aliquota, setAliquota] = useState<number | null>(null);
  const [temIntegracao, setTemIntegracao] = useState(false);
  const [aliquotaAberta, setAliquotaAberta] = useState(false);
  const [aliquotaTexto, setAliquotaTexto] = useState('');
  const [tributosAprox, setTributosAprox] = useState<number | null>(null);
  const [tributosTexto, setTributosTexto] = useState('');
  const [aliquotaErro, setAliquotaErro] = useState<string | null>(null);
  const [salvandoAliquota, setSalvandoAliquota] = useState(false);
  useEffect(() => {
    if (!isLideranca) return;
    (async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;
      const res = await fetch('/api/pulse/fiscal/aliquota', { headers: { Authorization: `Bearer ${session.access_token}` } });
      const json = await res.json().catch(() => ({}));
      if (res.ok) { setTemIntegracao(!!json.integracao); setAliquota(json.aliquota ?? null); setTributosAprox(json.tributosAprox ?? null); }
    })();
  }, [isLideranca]);
  const salvarAliquota = async () => {
    setSalvandoAliquota(true); setAliquotaErro(null);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error('Sessão expirada.');
      const res = await fetch('/api/pulse/fiscal/aliquota', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ aliquota: Number(aliquotaTexto.replace(',', '.')), tributosAprox: tributosTexto ? Number(tributosTexto.replace(',', '.')) : null }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || `Erro ${res.status}`);
      setAliquota(json.aliquota); setTributosAprox(json.tributosAprox ?? null); setAliquotaAberta(false);
    } catch (e) { setAliquotaErro(e instanceof Error ? e.message : 'Erro ao salvar.'); }
    finally { setSalvandoAliquota(false); }
  };

  // Excluir nota lançada errada — desfaz estoque/financeiro que ela gerou. Só diretor/gerente.
  const [excluirAlvo, setExcluirAlvo] = useState<NotaFiscal | null>(null);
  const [excluirTexto, setExcluirTexto] = useState('');
  const [excluindo, setExcluindo] = useState(false);
  const [excluirErro, setExcluirErro] = useState<string | null>(null);

  const confirmarExclusaoNota = async () => {
    if (!excluirAlvo) return;
    setExcluindo(true); setExcluirErro(null);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error('Sessão expirada.');
      const res = await fetch('/api/pulse/excluir-nota', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ notaId: excluirAlvo.id, confirmacao: excluirTexto.trim() }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.erro || `Erro ${res.status}`);
      setExcluirAlvo(null); setExcluirTexto('');
      carregar();
    } catch (e: any) { setExcluirErro(e?.message || 'Erro ao excluir.'); }
    finally { setExcluindo(false); }
  };

  const [notas, setNotas] = useState<NotaFiscal[]>([]);
  const [servicos, setServicos] = useState<ServicoConfig[]>([]);
  const [loading, setLoading] = useState(true);
  const [filtroTipo, setFiltroTipo] = useState<'todos' | 'entrada' | 'saida'>('todos');
  const [filtroStatus, setFiltroStatus] = useState<string>('todos');
  const [filtroPeriodo, setFiltroPeriodo] = useState<typeof PERIODOS[number]['id']>('90d');
  const [busca, setBusca] = useState('');
  const [chaveCopiada, setChaveCopiada] = useState<number | null>(null);
  const [notaEmRevisao, setNotaEmRevisao] = useState<NotaFiscal | null>(null);
  const [verNotaId, setVerNotaId] = useState<number | null>(null);
  const [lancarNotaAberto, setLancarNotaAberto] = useState(false);
  const [remessaAberta, setRemessaAberta] = useState<false | 'conserto' | 'brinde'>(false);
  const [buscandoHistorico, setBuscandoHistorico] = useState(false);
  const [resultadoHistorico, setResultadoHistorico] = useState<string | null>(null);
  const [buscandoHistoricoSaida, setBuscandoHistoricoSaida] = useState(false);
  const [resultadoHistoricoSaida, setResultadoHistoricoSaida] = useState<string | null>(null);
  // "Agora" travado num state em vez de Date.now() dentro do useMemo — chamar função
  // impura no render é proibido pela regra de pureza do React. A tela não fica aberta
  // por dias, então fixar na montagem é suficiente pro corte de período.
  const [agora] = useState(() => Date.now());
  const [qtdVisivel, setQtdVisivel] = useState(LOTE_RENDER);

  const carregar = useCallback(() => {
    if (!perfil?.empresa_id) return;
    setLoading(true);
    Promise.all([
      supabase.from('fiscal_notas').select(NOTAS_COLUNAS).eq('empresa_id', perfil.empresa_id)
        .order('data_emissao', { ascending: false, nullsFirst: false })
        .order('created_at', { ascending: false })
        .limit(1000),
      supabase.from('servicos').select('*').eq('empresa_id', perfil.empresa_id).order('nome'),
    ]).then(([resNotas, resServicos]) => {
      if (resNotas.data) setNotas(resNotas.data as NotaFiscal[]);
      if (resServicos.data) setServicos(resServicos.data as ServicoConfig[]);
      setLoading(false);
    });
  }, [perfil?.empresa_id]);

  useEffect(() => { carregar(); }, [carregar]);

  const buscarHistoricoCompleto = async () => {
    setBuscandoHistorico(true); setResultadoHistorico(null);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error('Sessão expirada.');
      const res = await fetch('/api/pulse/fiscal/backfill', {
        method: 'POST',
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Erro ao buscar histórico.');
      const partes = [
        `${json.notasNovas} nota(s) nova(s) encontrada(s) no histórico`,
        `${json.notasComItens} com itens lidos do XML`,
      ];
      if (json.falhas) partes.push(`${json.falhas} falharam`);
      let msg = partes.join(', ') + '.';
      if (json.rateLimitado) msg += ' Parou por excesso de chamada ao Focus NFe (rate limit) — clique em "Buscar histórico completo" de novo pra continuar de onde parou.';
      else if (json.parcial) msg += ` Ainda restam ~${json.restantesEstimado} nota(s) pra processar — clique de novo pra continuar.`;
      setResultadoHistorico(msg);
      carregar();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'falha ao buscar histórico.';
      setResultadoHistorico(`Erro: ${msg}`);
    } finally {
      setBuscandoHistorico(false);
    }
  };

  // Nota de saída não tem endpoint de "listar histórico" no Focus NFe (só o webhook, que
  // só pega daqui pra frente) — o único jeito de trazer nota antiga é pelo backup mensal,
  // ver focusNfeBackupSaida.ts.
  const buscarHistoricoSaida = async () => {
    setBuscandoHistoricoSaida(true); setResultadoHistoricoSaida(null);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error('Sessão expirada.');
      const res = await fetch('/api/pulse/fiscal/backfill-saida', {
        method: 'POST',
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Erro ao buscar histórico de saída.');
      const partes = [
        `${json.mesesEncontrados} mês(es) de backup encontrado(s) no Focus NFe`,
        `${json.xmlsLidos} XML(s) lido(s) no total`,
        `${json.xmlsDeSaidaEncontrados} de saída (dessa empresa)`,
        `${json.notasNovas} nota(s) de saída nova(s) gravada(s)`,
      ];
      if (json.falhas) partes.push(`${json.falhas} falha(s)`);
      setResultadoHistoricoSaida(partes.join(', ') + '.');
      carregar();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'falha ao buscar histórico de saída.';
      setResultadoHistoricoSaida(`Erro: ${msg}`);
    } finally {
      setBuscandoHistoricoSaida(false);
    }
  };

  const filtradas = useMemo(() => {
    const limite = filtroPeriodo === 'tudo' || !agora ? null : agora - DIAS_PERIODO[filtroPeriodo] * 86400000;
    return notas.filter(n => {
      // data_emissao pode vir vazia (webhook sem o campo) — nesses casos vale o created_at,
      // senão a nota sumiria de qualquer filtro de período que não fosse "Tudo".
      const referencia = new Date(n.data_emissao || n.created_at).getTime();
      if (limite && referencia < limite) return false;
      if (filtroTipo !== 'todos' && n.tipo !== filtroTipo) return false;
      if (filtroStatus !== 'todos' && n.status !== filtroStatus) return false;
      if (busca.trim()) {
        const alvo = busca.trim().toLowerCase();
        const campos = [n.nome_participante, n.cnpj_participante, n.numero, numeroSerieDaNota(n)?.numero, n.chave_acesso].map(c => (c || '').toLowerCase());
        if (!campos.some(c => c.includes(alvo))) return false;
      }
      return true;
    });
  }, [notas, filtroTipo, filtroStatus, filtroPeriodo, busca, agora]);

  // Filtro mudou → volta pro primeiro lote (ajuste durante o render, sem useEffect).
  const [filtradasAnterior, setFiltradasAnterior] = useState(filtradas);
  if (filtradasAnterior !== filtradas) {
    setFiltradasAnterior(filtradas);
    setQtdVisivel(LOTE_RENDER);
  }

  const totais = useMemo(() => {
    // Nota recusada/denegada não é faturamento (antes entrava no "Valor faturado").
    const validas = filtradas.filter(n => n.status !== 'cancelada' && !STATUS_NF_FALHA.includes(n.status));
    const entradas = validas.filter(n => n.tipo === 'entrada');
    const saidas = validas.filter(n => n.tipo === 'saida');
    const soma = (lista: NotaFiscal[]) => lista.reduce((s, n) => s + (n.valor_total || 0), 0);
    return {
      qtdEntradas: entradas.length, valorEntradas: soma(entradas),
      qtdSaidas: saidas.length, valorSaidas: soma(saidas),
      pendentes: filtradas.filter(n => n.status === 'pendente').length,
    };
  }, [filtradas]);

  // Status do processamento de itens, sempre sobre TODAS as notas (não só o filtro de
  // período ativo) — é um indicador de sistema, não uma métrica que devia sumir se
  // alguém filtrar pra "30 dias". Explica de forma persistente por que tanta nota não
  // tem o botão "Revisar itens": a SEFAZ libera o XML aos poucos, não na hora.
  const statusItens = useMemo(() => {
    const aguardandoXml = notas.filter(n => n.tipo === 'entrada' && n.origem === 'manifestacao_focus_nfe' && n.itens_status === 'sem_itens').length;
    const pendentesRevisao = notas.filter(n => n.itens_status === 'pendente_revisao').length;
    return { aguardandoXml, pendentesRevisao };
  }, [notas]);

  const copiarChave = (nota: NotaFiscal) => {
    if (!nota.chave_acesso) return;
    navigator.clipboard.writeText(nota.chave_acesso);
    setChaveCopiada(nota.id);
    setTimeout(() => setChaveCopiada(null), 1500);
  };

  if (authLoading) return <div className="p-8 flex justify-center"><Loader2 size={24} className="animate-spin text-slate-600" /></div>;

  if (!temPulse) {
    return (
      <div className="md:p-8 pb-20 text-white">
        <div className="bg-[#0F172A] border border-white/10 rounded-3xl p-10 text-center">
          <Activity size={32} className="text-slate-600 mx-auto mb-3" />
          <p className="text-slate-400 font-bold text-sm">O módulo Pulse não está ativo pra sua empresa ainda.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="md:p-8 pb-20 text-white">
      <header className="mb-4 md:mb-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl md:text-4xl font-black tracking-tighter uppercase italic text-[var(--cor-primaria)] flex items-center gap-2 md:gap-3">
            <Receipt className="w-6 h-6 md:w-8 md:h-8 shrink-0" /> Notas Fiscais
          </h1>
          <p className="hidden md:block text-slate-500 text-xs font-bold uppercase tracking-widest mt-1">Entradas capturadas na SEFAZ e saídas emitidas</p>
        </div>
        <div className="flex flex-wrap gap-2 w-full md:w-auto md:self-auto [&>*]:flex-1 md:[&>*]:flex-none [&>*]:justify-center">
          {isLideranca && (
            <button onClick={buscarHistoricoCompleto} disabled={buscandoHistorico} className="inline-flex items-center gap-2 bg-white/5 hover:bg-white/10 disabled:opacity-50 border border-white/10 text-slate-300 hover:text-white px-4 py-2.5 rounded-xl font-black text-xs uppercase tracking-widest transition-all">
              {buscandoHistorico ? <Loader2 size={14} className="animate-spin" /> : <History size={14} />}
              {buscandoHistorico ? 'Buscando...' : <><span className="md:hidden">Hist. entrada</span><span className="hidden md:inline">Buscar histórico (entrada)</span></>}
            </button>
          )}
          {isLideranca && (
            <button onClick={buscarHistoricoSaida} disabled={buscandoHistoricoSaida} title="Traz nota de saída emitida antes do webhook estar ativo, via backup mensal do Focus NFe" className="inline-flex items-center gap-2 bg-white/5 hover:bg-white/10 disabled:opacity-50 border border-white/10 text-slate-300 hover:text-white px-4 py-2.5 rounded-xl font-black text-xs uppercase tracking-widest transition-all">
              {buscandoHistoricoSaida ? <Loader2 size={14} className="animate-spin" /> : <History size={14} />}
              {buscandoHistoricoSaida ? 'Buscando...' : <><span className="md:hidden">Hist. saída</span><span className="hidden md:inline">Buscar histórico (saída)</span></>}
            </button>
          )}
          {isDiretor && temIntegracao && (
            <button onClick={() => { setAliquotaTexto(aliquota != null ? String(aliquota).replace('.', ',') : ''); setTributosTexto(tributosAprox != null ? String(tributosAprox).replace('.', ',') : ''); setAliquotaErro(null); setAliquotaAberta(true); }} title="Alíquota efetiva do Simples Nacional — usada no crédito de ICMS (CSOSN 101). Atualize todo mês com o valor da contabilidade." className={`inline-flex items-center gap-2 border px-4 py-2.5 rounded-xl font-black text-xs uppercase tracking-widest transition-all ${aliquota != null ? 'bg-white/5 hover:bg-white/10 border-white/10 text-slate-300' : 'bg-amber-500/10 border-amber-500/30 text-amber-300'}`}>
              % Simples: {aliquota != null ? `${aliquota.toLocaleString('pt-BR')}%` : 'definir'}
              {aliquota != null && <span className="text-slate-500">· IBPT: {tributosAprox != null ? `${tributosAprox.toLocaleString('pt-BR')}%` : '—'}</span>}
            </button>
          )}
          {isDiretor && temIntegracao && (
            <button onClick={() => setRemessaAberta('conserto')} title="Nota avulsa de remessa para conserto / garantia (CFOP 5915/6915)" className="inline-flex items-center gap-2 bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-300 px-4 py-2.5 rounded-xl font-black text-xs uppercase tracking-widest transition-all">
              <Wrench size={14} /> Remessa p/ conserto
            </button>
          )}
          {isDiretor && temIntegracao && (
            <button onClick={() => setRemessaAberta('brinde')} title="Nota avulsa de remessa em bonificação, doação ou brinde (CFOP 5910/6910), sem cobrança" className="inline-flex items-center gap-2 bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-300 px-4 py-2.5 rounded-xl font-black text-xs uppercase tracking-widest transition-all">
              <Gift size={14} /> Brinde
            </button>
          )}
          <button onClick={() => setLancarNotaAberto(true)} className="inline-flex items-center gap-2 bg-purple-500 hover:bg-purple-600 text-white px-4 py-2.5 rounded-xl font-black text-xs uppercase tracking-widest transition-all">
            <Plus size={14} /> Lançar Nota Fiscal
          </button>
        </div>
      </header>

      {(statusItens.aguardandoXml > 0 || statusItens.pendentesRevisao > 0) && (
        <div className="mb-4 rounded-xl p-3 bg-white/[0.03] border border-white/10 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-bold">
          {statusItens.pendentesRevisao > 0 && (
            <span className="text-purple-300">📋 {statusItens.pendentesRevisao} nota(s) prontas pra revisar (badge &quot;Revisar itens&quot; na lista abaixo)</span>
          )}
          {statusItens.aguardandoXml > 0 && (
            <span className="text-slate-500">⏳ {statusItens.aguardandoXml} nota(s) ainda aguardando a SEFAZ liberar o XML completo — o sistema tenta de novo sozinho todo dia, não precisa fazer nada</span>
          )}
        </div>
      )}

      {resultadoHistorico && (
        <div className={`mb-4 rounded-xl p-3 text-xs font-bold ${resultadoHistorico.startsWith('Erro') ? 'bg-red-500/10 border border-red-500/20 text-red-400' : 'bg-emerald-500/10 border border-emerald-500/20 text-emerald-300'}`}>
          {resultadoHistorico}
        </div>
      )}

      {resultadoHistoricoSaida && (
        <div className={`mb-4 rounded-xl p-3 text-xs font-bold ${resultadoHistoricoSaida.startsWith('Erro') ? 'bg-red-500/10 border border-red-500/20 text-red-400' : 'bg-emerald-500/10 border border-emerald-500/20 text-emerald-300'}`}>
          {resultadoHistoricoSaida}
        </div>
      )}

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
        <div className="bg-[#0F172A] border border-white/10 rounded-2xl p-4">
          <p className="text-[9px] font-black text-slate-500 uppercase tracking-widest flex items-center gap-1"><TrendingDown size={10} /> Notas de entrada</p>
          <p className="text-xl font-black text-purple-400 mt-1">{totais.qtdEntradas}</p>
        </div>
        <div className="bg-[#0F172A] border border-white/10 rounded-2xl p-4">
          <p className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Valor comprado</p>
          <p className="text-xl font-black text-white mt-1">R$ {totais.valorEntradas.toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}</p>
        </div>
        <div className="bg-[#0F172A] border border-white/10 rounded-2xl p-4">
          <p className="text-[9px] font-black text-slate-500 uppercase tracking-widest flex items-center gap-1"><TrendingUp size={10} /> Notas de saída</p>
          <p className="text-xl font-black text-orange-400 mt-1">{totais.qtdSaidas}</p>
        </div>
        <div className="bg-[#0F172A] border border-white/10 rounded-2xl p-4">
          <p className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Valor faturado</p>
          <p className="text-xl font-black text-[var(--cor-primaria)] mt-1">R$ {totais.valorSaidas.toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}</p>
        </div>
      </div>

      <div className="bg-[#0F172A] border border-white/10 rounded-2xl p-4 mb-4 space-y-3">
        <div className="flex items-center gap-2 bg-black/30 border border-white/10 rounded-xl px-3 py-2.5">
          <Search size={14} className="text-slate-500 flex-shrink-0" />
          <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Buscar por fornecedor/cliente, CNPJ, número ou chave de acesso..." className="flex-1 bg-transparent outline-none text-white text-sm" />
          {busca && <button onClick={() => setBusca('')} className="text-slate-500 hover:text-white"><X size={14} /></button>}
        </div>
        <div className="flex flex-wrap gap-2 items-center">
          <span className="text-[10px] font-black text-slate-500 uppercase tracking-widest flex items-center gap-1"><Filter size={11} /> Filtros:</span>
          <select value={filtroTipo} onChange={e => setFiltroTipo(e.target.value as 'todos' | 'entrada' | 'saida')} className="bg-black/30 border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-[var(--cor-primaria)]">
            <option value="todos" className="bg-[#0B1120]">Entrada e saída</option>
            <option value="entrada" className="bg-[#0B1120]">Só entrada (compras)</option>
            <option value="saida" className="bg-[#0B1120]">Só saída (vendas)</option>
          </select>
          <select value={filtroStatus} onChange={e => setFiltroStatus(e.target.value)} className="bg-black/30 border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-[var(--cor-primaria)]">
            <option value="todos" className="bg-[#0B1120]">Todos os status</option>
            {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k} className="bg-[#0B1120]">{v.label}</option>)}
          </select>
          <div className="flex gap-1 bg-black/30 border border-white/10 rounded-lg p-1">
            {PERIODOS.map(p => (
              <button key={p.id} onClick={() => setFiltroPeriodo(p.id)} className={`px-2.5 py-1 rounded text-[10px] font-black uppercase transition-all ${filtroPeriodo === p.id ? 'bg-[var(--cor-primaria)] text-[#0B1120]' : 'text-slate-400 hover:text-white'}`}>
                {p.label}
              </button>
            ))}
          </div>
          {totais.pendentes > 0 && (
            <span className="text-[10px] font-black text-amber-400 bg-amber-500/10 border border-amber-500/20 px-2 py-1 rounded uppercase tracking-widest">
              {totais.pendentes} aguardando SEFAZ
            </span>
          )}
        </div>
      </div>

      <div className="bg-[#0F172A] border border-white/10 rounded-3xl overflow-hidden min-h-[240px]">
        {loading ? (
          <div className="flex justify-center py-16"><Loader2 size={20} className="animate-spin text-slate-600" /></div>
        ) : filtradas.length === 0 ? (
          <div className="p-14 text-center">
            <Receipt size={28} className="text-slate-600 mx-auto mb-2" />
            <p className="text-slate-500 text-sm font-bold">Nenhuma nota fiscal nesse filtro.</p>
            <p className="text-slate-600 text-xs mt-1">As notas de compra aparecem sozinhas assim que a SEFAZ avisar o Focus NFe.</p>
          </div>
        ) : (
          <div className="divide-y divide-white/5">
            {filtradas.slice(0, qtdVisivel).map(n => {
              const status = STATUS_LABEL[n.status] || { label: n.status, cor: 'text-slate-400 bg-white/5 border-white/10' };
              const entrada = n.tipo === 'entrada';
              return (
                <div key={n.id} className="flex items-start gap-3 p-4">
                  <span className={`shrink-0 text-[8px] font-black px-2 py-1 rounded border uppercase tracking-widest ${entrada ? 'text-purple-400 bg-purple-500/10 border-purple-500/20' : 'text-orange-400 bg-orange-500/10 border-orange-500/20'}`}>
                    {entrada ? 'Entrada' : 'Saída'}
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <p className="text-white font-bold text-sm truncate">{n.nome_participante || (entrada ? 'Fornecedor não identificado' : 'Cliente não identificado')}</p>
                      {(() => { const ns = numeroSerieDaNota(n); return ns ? (
                        <span className="text-[10px] font-black bg-white/10 text-white px-2 py-0.5 rounded border border-white/10 whitespace-nowrap" title={ns.serie ? `Série ${ns.serie}` : undefined}>NF {ns.numero}{ns.serie ? ` · Série ${ns.serie}` : ''}</span>
                      ) : null; })()}
                      <span className={`text-[8px] font-black px-1.5 py-0.5 rounded border uppercase ${status.cor}`}>{status.label}</span>
                      <span className="text-[8px] font-black bg-white/5 text-slate-500 px-1.5 py-0.5 rounded uppercase">{ORIGEM_LABEL[n.origem] || n.origem}</span>
                      {ehNfComplementar(n.ref_focus_nfe) && (
                        <span className="text-[8px] font-black bg-sky-500/10 text-sky-300 border border-sky-500/20 px-1.5 py-0.5 rounded uppercase">Complementar</span>
                      )}
                      {n.itens_status === 'pendente_revisao' && (
                        <button onClick={() => setNotaEmRevisao(n)} className="inline-flex items-center gap-1 text-[8px] font-black px-1.5 py-0.5 rounded border uppercase bg-purple-500/10 border-purple-500/20 text-purple-300 hover:bg-purple-500/20 transition-colors">
                          <ListChecks size={9} /> Revisar itens
                        </button>
                      )}
                      {entrada && n.itens_status === 'sem_itens' && n.status === 'autorizada' && (
                        <button onClick={() => setNotaEmRevisao(n)} className="inline-flex items-center gap-1 text-[8px] font-black px-1.5 py-0.5 rounded border uppercase bg-white/[0.03] border-white/10 text-slate-500 hover:text-slate-300 hover:bg-white/[0.06] transition-colors">
                          <PenLine size={9} /> Digitar itens na mão
                        </button>
                      )}
                      {n.itens_status === 'processado' && (
                        <button onClick={() => setVerNotaId(n.id)} className="inline-flex items-center gap-1 text-[8px] font-black px-1.5 py-0.5 rounded border uppercase bg-white/[0.03] border-white/10 text-slate-500 hover:text-slate-300 hover:bg-white/[0.06] transition-colors">
                          <ListChecks size={9} /> Ver itens
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-2 flex-wrap mt-0.5 text-[10px] text-slate-500">
                      {n.cnpj_participante && <span>{formatCnpj(n.cnpj_participante)}</span>}
                      {n.chave_acesso && (
                        <button onClick={() => copiarChave(n)} className="inline-flex items-center gap-1 hover:text-white transition-colors font-mono" title={n.chave_acesso}>
                          {chaveCopiada === n.id ? <Check size={10} className="text-emerald-400" /> : <Copy size={10} />}
                          {chaveCopiada === n.id ? 'copiada' : `...${n.chave_acesso.slice(-8)}`}
                        </button>
                      )}
                    </div>
                    {STATUS_NF_FALHA.includes(n.status) && motivoRecusaNf(n.observacao) && (
                      <p className="mt-1.5 text-[11px] text-red-300 bg-red-500/10 border border-red-500/20 rounded-lg px-2.5 py-1.5 leading-snug">
                        <b>Motivo da recusa:</b> {motivoRecusaNf(n.observacao)}
                        <span className="block text-red-300/70 mt-0.5">{n.ref_focus_nfe?.startsWith('nfrc') || n.ref_focus_nfe?.startsWith('nfrb')
                          ? `Corrija e emita de novo pelo botão "${n.ref_focus_nfe.startsWith('nfrb') ? 'Brinde' : 'Remessa p/ conserto'}".`
                          : 'Corrija e emita de novo pela venda (Nova Venda → Histórico → venda → Emitir NF).'}</span>
                      </p>
                    )}
                    {(n.danfe_url || n.xml_url) && (
                      <div className="flex items-center gap-2 mt-1.5">
                        {n.danfe_url && (
                          <a href={n.danfe_url} target="_blank" rel="noopener noreferrer" onClick={e => abrirArquivo(n.danfe_url!, e)} className="inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-widest text-slate-400 hover:text-white bg-white/5 hover:bg-white/10 border border-white/10 px-2 py-1 rounded-lg transition-all">
                            <FileText size={10} /> DANFE
                          </a>
                        )}
                        {n.xml_url && (
                          <a href={n.xml_url} target="_blank" rel="noopener noreferrer" onClick={e => abrirArquivo(n.xml_url!, e)} className="inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-widest text-slate-400 hover:text-white bg-white/5 hover:bg-white/10 border border-white/10 px-2 py-1 rounded-lg transition-all">
                            <FileCode2 size={10} /> XML
                          </a>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="text-right shrink-0 flex items-start gap-2">
                    <div>
                      <p className={`font-black text-sm ${entrada ? 'text-purple-400' : 'text-[var(--cor-primaria)]'}`}>
                        {n.valor_total != null ? `R$ ${n.valor_total.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}` : '—'}
                      </p>
                      <p className="text-slate-600 text-[10px] mt-0.5">
                        {new Date(n.data_emissao || n.created_at).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' })}
                      </p>
                    </div>
                    {isDiretor && n.status === 'autorizada' && n.tipo === 'saida' && n.chave_acesso && !ehNfComplementar(n.ref_focus_nfe) && (
                      <button onClick={() => abrirComplementar(n)} title="Emitir NF complementar de valor desta nota (só diretoria)" className="text-[9px] font-black uppercase text-sky-300 hover:text-sky-200 border border-sky-500/30 hover:bg-sky-500/10 rounded-lg px-2 py-1 mt-0.5 whitespace-nowrap">
                        <Plus size={9} className="inline -mt-0.5" /> Complementar
                      </button>
                    )}
                    {isDiretor && n.status === 'autorizada' && n.tipo === 'saida' && n.ref_focus_nfe && (
                      <button onClick={() => { setCancelarAlvo(n); setJustificativa(''); setCancelarErro(null); }} title="Cancelar esta NF na SEFAZ (só diretoria)" className="text-[9px] font-black uppercase text-red-400 hover:text-red-300 border border-red-500/30 hover:bg-red-500/10 rounded-lg px-2 py-1 mt-0.5 whitespace-nowrap">
                        Cancelar NF
                      </button>
                    )}
                    {isLideranca && (
                      <button onClick={() => { setExcluirAlvo(n); setExcluirTexto(''); setExcluirErro(null); }} title="Excluir esta nota (desfaz estoque e financeiro ligados a ela)" className="text-slate-600 hover:text-red-400 p-1 mt-0.5">
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
            {filtradas.length > qtdVisivel && (
              <button onClick={() => setQtdVisivel(q => q + LOTE_RENDER * 2)} className="w-full py-3 text-[10px] font-black uppercase tracking-widest text-slate-400 hover:text-white hover:bg-white/[0.03] transition-colors">
                Mostrar mais ({filtradas.length - qtdVisivel} restantes)
              </button>
            )}
          </div>
        )}
      </div>
      {!loading && notas.length >= 1000 && (
        <p className="text-slate-600 text-[10px] text-center mt-3">Mostrando as 1000 notas mais recentes — refine os filtros pra achar algo mais antigo.</p>
      )}

      {aliquotaAberta && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4" onClick={() => !salvandoAliquota && setAliquotaAberta(false)}>
          <div className="bg-[#0F172A] border border-white/10 rounded-3xl p-6 w-full max-w-sm shadow-2xl" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-black text-white uppercase italic text-lg">Alíquota do Simples</h3>
              <button onClick={() => setAliquotaAberta(false)} className="text-slate-500 hover:text-white p-1"><X size={18} /></button>
            </div>
            <p className="text-slate-400 text-xs leading-relaxed mb-4">Alíquota efetiva do mês, informada pela contabilidade. Sai como crédito de ICMS (CSOSN 101) nas notas para clientes com inscrição estadual. Atualize todo mês.</p>
            <div className="flex items-center gap-2 mb-3">
              <input value={aliquotaTexto} onChange={e => setAliquotaTexto(e.target.value.replace(/[^\d,.]/g, ''))} inputMode="decimal" placeholder="3,83" className="flex-1 bg-black/40 border border-white/10 rounded-xl py-3 px-4 text-white text-sm outline-none focus:border-[var(--cor-primaria)]" />
              <span className="text-slate-400 font-black">%</span>
            </div>
            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1 block">Tributos aproximados (IBPT, Lei 12.741)</label>
            <p className="text-slate-500 text-[11px] leading-snug mb-2">Sai nas notas de venda como &quot;Valor aproximado dos tributos&quot;. Use o % da tabela IBPT do NCM. Deixe vazio pra não informar.</p>
            <div className="flex items-center gap-2 mb-3">
              <input value={tributosTexto} onChange={e => setTributosTexto(e.target.value.replace(/[^\d,.]/g, ''))} inputMode="decimal" placeholder="29,1" className="flex-1 bg-black/40 border border-white/10 rounded-xl py-3 px-4 text-white text-sm outline-none focus:border-[var(--cor-primaria)]" />
              <span className="text-slate-400 font-black">%</span>
            </div>
            {aliquotaErro && <div className="bg-red-500/10 border border-red-500/20 text-red-400 text-xs font-bold p-3 rounded-xl mb-3">{aliquotaErro}</div>}
            <button onClick={salvarAliquota} disabled={salvandoAliquota || !aliquotaTexto} className="w-full bg-[var(--cor-primaria)] text-[#0B1120] font-black uppercase text-xs tracking-widest py-3.5 rounded-xl flex items-center justify-center gap-2 disabled:opacity-40">
              {salvandoAliquota ? <Loader2 size={14} className="animate-spin" /> : null} Salvar
            </button>
          </div>
        </div>
      )}

      {remessaAberta && (
        <RemessaConsertoModal
          tipo={remessaAberta}
          onFechar={() => setRemessaAberta(false)}
          onEmitida={() => { setRemessaAberta(false); carregar(); setTimeout(carregar, 5000); }}
        />
      )}

      {complementarAlvo && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4" onClick={() => !compEnviando && setComplementarAlvo(null)}>
          <div className="bg-[#0F172A] border border-sky-500/30 rounded-3xl p-6 w-full max-w-md shadow-2xl max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <div className="min-w-0">
                <h3 className="font-black text-white uppercase italic text-lg">NF complementar</h3>
                <p className="text-slate-500 text-xs font-bold truncate">{complementarAlvo.nome_participante || '—'} · {numeroSerieDaNota(complementarAlvo)?.numero ? `NF ${numeroSerieDaNota(complementarAlvo)!.numero}` : `#${complementarAlvo.id}`} · R$ {(complementarAlvo.valor_total || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</p>
              </div>
              <button onClick={() => setComplementarAlvo(null)} className="text-slate-500 hover:text-white p-1"><X size={18} /></button>
            </div>
            <div className="bg-sky-500/10 border border-sky-500/20 rounded-2xl p-4 text-sky-200 text-xs font-bold leading-relaxed mb-4">
              Complemento de <b>valor</b>: a nota leva <b>só a diferença</b> e fica ligada à NF original. Use o mesmo CFOP e NCM da nota original. Se o aumento for de itens/opcionais novos, confirme com o contador antes — pode ser caso de nota nova.
            </div>
            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1 block">Valor da diferença (R$)</label>
            <input value={compValor} onChange={e => setCompValor(e.target.value.replace(/[^\d.,]/g, ''))} inputMode="decimal" placeholder="Ex: 15.000,00" className="w-full bg-black/40 border border-white/10 rounded-xl py-3 px-4 text-white text-sm outline-none focus:border-sky-500 mb-3" />
            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1 block">Motivo (sai na descrição da nota)</label>
            <input value={compMotivo} onChange={e => setCompMotivo(e.target.value.slice(0, 80))} placeholder="Ex: reajuste do valor do pedido" className="w-full bg-black/40 border border-white/10 rounded-xl py-3 px-4 text-white text-sm outline-none focus:border-sky-500 mb-3" />
            <div className="grid grid-cols-2 gap-3 mb-3">
              <div>
                <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1 block">CFOP (da original)</label>
                <input value={compCfop} onChange={e => setCompCfop(e.target.value.replace(/\D/g, '').slice(0, 4))} inputMode="numeric" className="w-full bg-black/40 border border-white/10 rounded-xl py-3 px-4 text-white text-sm outline-none focus:border-sky-500" />
              </div>
              <div>
                <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1 block">NCM</label>
                <input value={compNcm} onChange={e => setCompNcm(e.target.value.replace(/\D/g, '').slice(0, 8))} inputMode="numeric" className="w-full bg-black/40 border border-white/10 rounded-xl py-3 px-4 text-white text-sm outline-none focus:border-sky-500" />
              </div>
            </div>
            {compErro && <div className="bg-red-500/10 border border-red-500/20 text-red-400 text-xs font-bold p-3 rounded-xl mb-3">{compErro}</div>}
            <button onClick={confirmarComplementar} disabled={compEnviando || !compValor || compMotivo.trim().length < 5 || compCfop.length !== 4 || compNcm.length !== 8} className="w-full bg-sky-500 hover:bg-sky-600 text-white font-black uppercase text-xs tracking-widest py-4 rounded-xl transition-all flex items-center justify-center gap-2 disabled:opacity-40">
              {compEnviando ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />} {compEnviando ? 'Enviando pra SEFAZ...' : 'Emitir NF complementar'}
            </button>
          </div>
        </div>
      )}

      {cancelarAlvo && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4" onClick={() => !cancelando && setCancelarAlvo(null)}>
          <div className="bg-[#0F172A] border border-red-500/30 rounded-3xl p-6 w-full max-w-md shadow-2xl" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <div className="min-w-0">
                <h3 className="font-black text-white uppercase italic text-lg">Cancelar nota fiscal</h3>
                <p className="text-slate-500 text-xs font-bold truncate">{cancelarAlvo.nome_participante || '—'} · {numeroSerieDaNota(cancelarAlvo)?.numero ? `NF ${numeroSerieDaNota(cancelarAlvo)!.numero}` : `#${cancelarAlvo.id}`} · R$ {(cancelarAlvo.valor_total || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</p>
              </div>
              <button onClick={() => setCancelarAlvo(null)} className="text-slate-500 hover:text-white p-1"><X size={18} /></button>
            </div>
            <div className="bg-red-500/10 border border-red-500/20 rounded-2xl p-4 text-red-300 text-xs font-bold leading-relaxed mb-4">
              O cancelamento é feito na SEFAZ e não pode ser desfeito. A SEFAZ só aceita cancelar até <b>24 horas</b> depois da autorização — fora desse prazo ela recusa e o motivo aparece aqui. Se a nota tiver NF de remessa (NF2) ou complementar ligada, cancele essa primeiro.
            </div>
            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1 block">Justificativa (mín. 15 caracteres — vai para a SEFAZ)</label>
            <textarea value={justificativa} onChange={e => setJustificativa(e.target.value.slice(0, 255))} rows={3} placeholder="Ex: Nota emitida com valor incorreto, será reemitida." className="w-full bg-black/40 border border-white/10 rounded-xl py-3 px-4 text-white text-sm outline-none focus:border-red-500 resize-none" />
            <p className={`text-[10px] font-bold mb-3 ${justificativa.trim().length >= 15 ? 'text-slate-500' : 'text-amber-400'}`}>{justificativa.trim().length}/255</p>
            {cancelarErro && <div className="bg-red-500/10 border border-red-500/20 text-red-400 text-xs font-bold p-3 rounded-xl mb-3">{cancelarErro}</div>}
            <button onClick={confirmarCancelamentoNf} disabled={cancelando || justificativa.trim().length < 15} className="w-full bg-red-500 hover:bg-red-600 text-white font-black uppercase text-xs tracking-widest py-4 rounded-xl transition-all flex items-center justify-center gap-2 disabled:opacity-40">
              {cancelando ? <Loader2 size={16} className="animate-spin" /> : null} {cancelando ? 'Cancelando na SEFAZ...' : 'Cancelar nota fiscal'}
            </button>
          </div>
        </div>
      )}

      {excluirAlvo && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4" onClick={() => !excluindo && setExcluirAlvo(null)}>
          <div className="bg-[#0F172A] border border-red-500/30 rounded-3xl p-6 w-full max-w-md shadow-2xl" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="font-black text-white uppercase italic text-lg flex items-center gap-2"><Trash2 size={18} className="text-red-400" /> Excluir nota fiscal</h3>
                <p className="text-slate-500 text-xs font-bold truncate">{excluirAlvo.nome_participante || '—'} · {numeroSerieDaNota(excluirAlvo)?.numero ? `NF ${numeroSerieDaNota(excluirAlvo)!.numero}` : `#${excluirAlvo.id}`}</p>
              </div>
              <button onClick={() => setExcluirAlvo(null)} className="text-slate-500 hover:text-white p-1"><X size={18} /></button>
            </div>
            <div className="bg-red-500/10 border border-red-500/20 rounded-2xl p-4 text-red-300 text-xs font-bold leading-relaxed mb-4">
              Isso apaga a nota <b>de vez, sem deixar rastro</b>, e não dá pra desfazer. Junto vão: {excluirAlvo.tipo === 'entrada' ? 'a quantidade que ela somou volta a ser retirada do' : 'a quantidade que ela baixou volta pro'} estoque, os itens dela e o lançamento (conta a pagar/receber) que ela gerou no Financeiro — se já estiver pago, primeiro estorne no Financeiro.
            </div>
            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1 block">Digite EXCLUIR pra confirmar</label>
            <input value={excluirTexto} onChange={e => setExcluirTexto(e.target.value)} placeholder="EXCLUIR" className="w-full bg-black/40 border border-white/10 rounded-xl py-3 px-4 text-white text-sm outline-none focus:border-red-500 mb-3" />
            {excluirErro && <div className="bg-red-500/10 border border-red-500/20 text-red-400 text-xs font-bold p-3 rounded-xl mb-3">{excluirErro}</div>}
            <button onClick={confirmarExclusaoNota} disabled={excluindo || excluirTexto.trim() !== 'EXCLUIR'} className="w-full bg-red-500 hover:bg-red-600 text-white font-black uppercase text-xs tracking-widest py-4 rounded-xl transition-all flex items-center justify-center gap-2 disabled:opacity-40">
              {excluindo ? <Loader2 size={16} className="animate-spin" /> : <Trash2 size={16} />} {excluindo ? 'Excluindo...' : 'Excluir definitivamente'}
            </button>
          </div>
        </div>
      )}

      {notaEmRevisao && <RevisarItensNotaModal
        aberto={!!notaEmRevisao}
        onFechar={() => setNotaEmRevisao(null)}
        notaId={notaEmRevisao?.id ?? null}
        notaLabel={notaEmRevisao ? `${notaEmRevisao.nome_participante || 'Fornecedor'}${notaEmRevisao.numero ? ` — NF ${notaEmRevisao.numero}` : ''}` : ''}
        servicos={servicos}
        empresaId={perfil?.empresa_id}
        userId={user?.id}
        onConcluido={carregar}
      />}

      {lancarNotaAberto && <LancarNotaFiscalModal
        aberto={lancarNotaAberto}
        onFechar={() => setLancarNotaAberto(false)}
        servicos={servicos}
        empresaId={perfil?.empresa_id}
        userId={user?.id}
        temCRM={temCRM}
        onConcluido={carregar}
      />}

      {verNotaId != null && <VerNotaFiscalModal aberto onFechar={() => setVerNotaId(null)} notaId={verNotaId} />}
    </div>
  );
}
