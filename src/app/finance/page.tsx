"use client";
import { useState, useEffect, useMemo } from 'react';
import { CDL } from '@/lib/cdl-config';
import {
  Plus, TrendingUp, AlertTriangle, FileText, Barcode,
  DollarSign, CheckCircle2, Clock, Filter, Loader2, X, RefreshCw,
  MessageCircle, Bell, History, QrCode, Copy, ExternalLink, Zap,
  Wallet, Trash2, Repeat, ChevronRight
} from 'lucide-react';
import { SkeletonPage } from '@/components/Skeleton';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/contexts/AuthContext';
import { resumirVencimentos, temAlgo, hojeLocal, diasAte, DIAS_AVISO_VENCIMENTO, type ResumoLado } from '@/lib/vencimentosFinanceiros';
import { useUnidades } from '@/lib/useUnidades';
import { planoPagamento, type LeadPagamento } from '@/lib/planoPagamento';

type Atividade = { id: number; tipo: string; descricao: string; created_at: string; };
type Despesa = {
  id: number;
  titulo: string;
  valor: number;
  categoria: string;
  status: 'pendente' | 'pago';
  data_vencimento: string;
  data_pagamento: string | null;
  unidade: string | null;
  recorrente: boolean;
  nf_numero: string | null;
  nf_chave_acesso: string | null;
  lead_id?: number | null;
};

const CATEGORIAS_DESPESA = ['Fornecedor', 'Aluguel', 'Salário', 'Imposto', 'Marketing', 'Software', 'Outro'];
type LeadFinance = {
  id: string;
  empresa: string;
  valor_total: number;
  status: string;
  unidade: string;
  telefone: string | null;
  contrato_inicio: string | null;
  contrato_fim: string | null;
  data_pagamento: string | null;
  created_at: string;
  atividades?: Atividade[];
  client_id?: string | null;
  cnpj?: string | null;
};

// Rótulo em cima da barra do gráfico Receita×Despesa precisa caber num espaço
// mínimo — valor cheio (R$ 1.370.381,60) estoura a largura da coluna mensal.
function formatCompacto(valor: number): string {
  if (valor >= 1000) return `${(valor / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}k`;
  return valor.toLocaleString('pt-BR', { maximumFractionDigits: 0 });
}

function FinanceiroPadrao({ isCDL }: { isCDL: boolean }) {
  const auth = useAuth() || {};
  const perfil = auth.perfil;
  const user = auth.user;
  const { unidades } = useUnidades(perfil?.empresa_id);
  // Data local — toISOString() é UTC e virava o dia às 21h (conta 'vencia' antes da hora).
  const hoje = hojeLocal();

  const [aba, setAba] = useState<'alertas' | 'inadimplencia' | 'conciliacao' | 'contas_pagar' | 'contas_receber' | 'dre'>('alertas');
  const [leads, setLeads] = useState<LeadFinance[]>([]);
  const [loading, setLoading] = useState(true);
  const [salvando, setSalvando] = useState<string | null>(null);

  const [filtroUnidade, setFiltroUnidade] = useState('');
  const [filtroDias, setFiltroDias] = useState('0');

  const [mesConciliacao, setMesConciliacao] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  });

  useEffect(() => {
    if (perfil?.empresa_id) carregarLeads();
  }, [perfil?.empresa_id]);

  // Boletos/Pix vencidos (Pulse) — separado do "Inadimplência" baseado em contrato_fim
  // (modelo de veiculação recorrente da rádio) porque é outro modelo de negócio: vendas
  // avulsas com parcelas cobradas via Asaas (leads.cobrancas_manuais), sem contrato_fim
  // nenhum. Sem isso, uma empresa Pulse nunca tinha nenhum boleto vencido aparecendo aqui,
  // mesmo com cobrança de verdade vencida e não paga — a aba simplesmente não olhava pra
  // esse dado. Consulta própria (não mistura com "leads" acima) pra não mudar a conta de
  // taxaInadimplencia/totalContratos, que hoje é só sobre contrato de rádio.
  const [leadsComCobranca, setLeadsComCobranca] = useState<any[]>([]);
  const [loadingBoletosVencidos, setLoadingBoletosVencidos] = useState(true);
  const [verificandoBoleto, setVerificandoBoleto] = useState<string | null>(null);

  useEffect(() => {
    if (perfil?.empresa_id) carregarLeadsComCobranca();
  }, [perfil?.empresa_id]);

  const carregarLeadsComCobranca = async () => {
    setLoadingBoletosVencidos(true);
    const { data } = await supabase
      .from('leads')
      .select('id, empresa, telefone, unidade, cobrancas_manuais')
      .eq('empresa_id', perfil?.empresa_id)
      .eq('status', 'ganho')
      .not('cobrancas_manuais', 'is', null)
      .limit(500);
    setLeadsComCobranca(data || []);
    setLoadingBoletosVencidos(false);
  };

  const boletosVencidos = useMemo(() => {
    const linhas: any[] = [];
    for (const lead of leadsComCobranca) {
      const cobrancas = Array.isArray(lead.cobrancas_manuais) ? lead.cobrancas_manuais : [];
      for (const c of cobrancas) {
        if (c.cancelada || c.pago || !c.vencimento || c.vencimento >= hoje) continue;
        linhas.push({
          ...c,
          leadId: lead.id, empresa: lead.empresa, telefone: lead.telefone, unidade: lead.unidade,
          diasVencido: Math.floor((Date.now() - new Date(c.vencimento + 'T00:00:00').getTime()) / 86400000),
        });
      }
    }
    return linhas
      .filter(l => !filtroUnidade || l.unidade === filtroUnidade)
      .sort((a, b) => b.diasVencido - a.diasVencido);
  }, [leadsComCobranca, hoje, filtroUnidade]);
  const totalBoletosVencidos = boletosVencidos.reduce((s, l) => s + (Number(l.valor) || 0), 0);

  const verificarStatusBoleto = async (leadId: number, asaasPaymentId: string) => {
    setVerificandoBoleto(asaasPaymentId);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error('Sessão expirada.');
      const res = await fetch('/api/financeiro/cobranca', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ leadId, asaasPaymentId }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.erro || 'Erro ao verificar status.');
      if (json.pago) {
        setLeadsComCobranca(prev => prev.map(l => l.id !== leadId ? l : {
          ...l,
          cobrancas_manuais: (l.cobrancas_manuais || []).map((c: any) =>
            c.asaasPaymentId === asaasPaymentId ? { ...c, pago: true, dataPagamento: json.dataPagamento } : c
          ),
        }));
      } else {
        alert(`Status na Asaas: ${json.status}. Ainda não está pago.`);
      }
    } catch (err: any) {
      alert(err?.message || 'Erro ao verificar status.');
    } finally {
      setVerificandoBoleto(null);
    }
  };

  // --- Contas a Pagar ---
  const [despesas, setDespesas] = useState<Despesa[]>([]);
  const [loadingDespesas, setLoadingDespesas] = useState(true);
  const [mesDespesas, setMesDespesas] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  });
  const [formDespesaAberto, setFormDespesaAberto] = useState(false);
  const [novaDespesa, setNovaDespesa] = useState({
    titulo: '', valor: '', categoria: CATEGORIAS_DESPESA[0], data_vencimento: '', unidade: '', recorrente: false,
  });
  const [salvandoDespesa, setSalvandoDespesa] = useState(false);

  useEffect(() => {
    if (perfil?.empresa_id) carregarDespesas();
  }, [perfil?.empresa_id]);

  const carregarDespesas = async () => {
    setLoadingDespesas(true);
    const { data } = await supabase
      .from('lancamentos')
      .select('id, titulo, valor, categoria, status, data_vencimento, data_pagamento, unidade, recorrente, nf_numero, nf_chave_acesso')
      .eq('empresa_id', perfil?.empresa_id)
      .eq('tipo', 'saida')
      .order('data_vencimento', { ascending: true });
    setDespesas((data || []) as Despesa[]);
    setLoadingDespesas(false);
  };

  const despesasDoMes = useMemo(
    () => despesas
      .filter(d => d.data_vencimento?.substring(0, 7) === mesDespesas)
      .filter(d => !filtroUnidade || d.unidade === filtroUnidade),
    [despesas, mesDespesas, filtroUnidade]
  );
  const totalDespesasMes = despesasDoMes.reduce((s, d) => s + (Number(d.valor) || 0), 0);
  const totalDespesasPagas = despesasDoMes.filter(d => d.status === 'pago').reduce((s, d) => s + (Number(d.valor) || 0), 0);
  const totalDespesasPendentes = totalDespesasMes - totalDespesasPagas;

  const criarDespesa = async () => {
    if (!novaDespesa.titulo.trim() || !novaDespesa.valor || !novaDespesa.data_vencimento) {
      return alert('Preencha título, valor e data de vencimento.');
    }
    setSalvandoDespesa(true);
    const payload = {
      titulo: novaDespesa.titulo.trim(),
      valor: Number(novaDespesa.valor),
      tipo: 'saida',
      categoria: novaDespesa.categoria,
      status: 'pendente',
      data_vencimento: novaDespesa.data_vencimento,
      unidade: novaDespesa.unidade || null,
      recorrente: novaDespesa.recorrente,
      user_id: user?.id,
      empresa_id: perfil?.empresa_id,
    };
    const { error } = await supabase.from('lancamentos').insert([payload]);
    setSalvandoDespesa(false);
    if (error) return alert('Erro ao salvar despesa: ' + error.message);
    setFormDespesaAberto(false);
    setNovaDespesa({ titulo: '', valor: '', categoria: CATEGORIAS_DESPESA[0], data_vencimento: '', unidade: '', recorrente: false });
    carregarDespesas();
  };

  // Data de pagamento escolhida por linha (marcar como pago com data diferente de hoje,
  // ex: registrar um pagamento que já aconteceu há alguns dias) — chave é o id do
  // lançamento, compartilhado entre despesas e entradas (mesma tabela, id nunca colide).
  const [dataPagamentoPorLinha, setDataPagamentoPorLinha] = useState<Record<number, string>>({});
  const [editandoDataPagoId, setEditandoDataPagoId] = useState<number | null>(null);

  const marcarDespesaPaga = async (id: number, data: string) => {
    setSalvando(String(id));
    await supabase.from('lancamentos').update({ status: 'pago', data_pagamento: data }).eq('id', id);
    setDespesas(prev => prev.map(d => d.id === id ? { ...d, status: 'pago', data_pagamento: data } : d));
    setSalvando(null);
  };

  const estornarDespesaPaga = async (id: number) => {
    setSalvando(String(id));
    await supabase.from('lancamentos').update({ status: 'pendente', data_pagamento: null }).eq('id', id);
    setDespesas(prev => prev.map(d => d.id === id ? { ...d, status: 'pendente', data_pagamento: null } : d));
    setSalvando(null);
  };

  // Corrige a data de um lançamento já marcado como pago, sem mexer no status — pro caso
  // de ter marcado com a data errada (ex: clicou "hoje" mas o pagamento foi há 3 dias).
  const corrigirDataPagamento = async (id: number, data: string, tabela: 'despesa' | 'entrada') => {
    setSalvando(String(id));
    await supabase.from('lancamentos').update({ data_pagamento: data }).eq('id', id);
    if (tabela === 'despesa') setDespesas(prev => prev.map(d => d.id === id ? { ...d, data_pagamento: data } : d));
    else setEntradas(prev => prev.map(d => d.id === id ? { ...d, data_pagamento: data } : d));
    setSalvando(null);
    setEditandoDataPagoId(null);
  };

  // --- Contas a Receber (entradas de venda — parcelas geradas pelo Pulse, boleto/Pix etc) ---
  const [entradas, setEntradas] = useState<Despesa[]>([]);
  const [loadingEntradas, setLoadingEntradas] = useState(true);
  const [mesEntradas, setMesEntradas] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  });

  useEffect(() => {
    if (perfil?.empresa_id) carregarEntradas();
  }, [perfil?.empresa_id]);

  const carregarEntradas = async () => {
    setLoadingEntradas(true);
    const { data } = await supabase
      .from('lancamentos')
      .select('id, titulo, valor, categoria, status, data_vencimento, data_pagamento, unidade, recorrente, nf_numero, nf_chave_acesso, lead_id')
      .eq('empresa_id', perfil?.empresa_id)
      .eq('tipo', 'entrada')
      .order('data_vencimento', { ascending: true });
    const lista = (data || []) as Despesa[];
    setEntradas(lista);
    await carregarLeadsDasEntradas(lista);
    setLoadingEntradas(false);
  };

  // --- Venda agrupada em Contas a Receber: a linha da venda abre nas parcelas ---
  // Parcelas vêm de dois jeitos: (a) venda com um lançamento por parcela (cargas/importações:
  // "TRAILER Fulano - Parcela 3/10"), cada uma com baixa própria no lançamento; (b) venda do
  // Pulse com um lançamento só do total — as parcelas são o plano da venda (entrada + carnê +
  // boletos Asaas, ver planoPagamento), com baixa manual em leads.parcelas_pagas, a mesma que
  // a tela da venda e o Portal do Cliente usam. Boleto Asaas pago dá baixa sozinho (webhook).
  const [leadsPlano, setLeadsPlano] = useState<Record<number, LeadPagamento & { id: number; empresa: string }>>({});
  const [vendasAbertas, setVendasAbertas] = useState<Set<number>>(new Set());
  const leadIdDe = (d: Despesa): number | null => {
    if (d.titulo.startsWith('RECORRENTE:')) return null; // cobrança do robô antigo: fica avulsa
    if (d.lead_id) return Number(d.lead_id);
    const m = d.titulo.startsWith('VENDA') ? d.titulo.match(/LD-(\d+)/) : null;
    return m ? Number(m[1]) : null;
  };
  const carregarLeadsDasEntradas = async (lista: Despesa[]) => {
    const ids = [...new Set(lista.map(leadIdDe).filter((x): x is number => Boolean(x)))];
    const mapa: Record<number, any> = {};
    for (let i = 0; i < ids.length; i += 200) {
      const { data } = await supabase.from('leads')
        .select('id, empresa, valor_total, valor_entrada, parcelas, vencimento, vencimentos_datas, parcelas_detalhe, cobrancas_manuais, parcelas_pagas')
        .in('id', ids.slice(i, i + 200));
      (data || []).forEach((l: any) => { mapa[l.id] = l; });
    }
    setLeadsPlano(mapa);
  };

  type ParcelaLinha = {
    chave: string; rotulo: string; valor: number; vencimento: string; pago: boolean; pagoEm: string | null;
    tipo: 'lancamento' | 'plano'; lanc?: Despesa; origem?: 'asaas' | 'contrato';
    pagoPelaAsaas?: boolean; vendaInteira?: boolean; boletoUrl?: string | null;
  };
  type GrupoVenda = { leadId: number; titulo: string; unidade: string | null; lancPrincipal: Despesa; parcelas: ParcelaLinha[] };

  const { gruposVenda, lancsAgrupados } = useMemo(() => {
    const porLead = new Map<number, Despesa[]>();
    entradas.forEach(d => {
      const id = leadIdDe(d);
      if (id) porLead.set(id, [...(porLead.get(id) || []), d]);
    });
    const grupos: GrupoVenda[] = [];
    const agrupados = new Set<number>();
    porLead.forEach((lancs, leadId) => {
      const lead = leadsPlano[leadId];
      let parcelas: ParcelaLinha[] = [];
      if (lancs.length > 1) {
        parcelas = [...lancs].sort((a, b) => (a.data_vencimento || '').localeCompare(b.data_vencimento || '')).map(l => ({
          chave: `l${l.id}`, rotulo: l.titulo.includes(' - ') ? l.titulo.substring(l.titulo.lastIndexOf(' - ') + 3) : l.titulo,
          valor: Number(l.valor) || 0, vencimento: l.data_vencimento, pago: l.status === 'pago', pagoEm: l.data_pagamento,
          tipo: 'lancamento', lanc: l,
        }));
      } else if (lead) {
        const lanc = lancs[0];
        const plano = planoPagamento(lead);
        if (plano.length <= 1) return;
        const algumMarcado = plano.some(p => p.pago);
        parcelas = plano.map(p => {
          // Venda inteira baixada de uma vez (botão antigo) e nenhuma parcela marcada: mostra
          // todas como pagas por essa baixa, pra não parecer que tem parcela em aberto.
          const vendaInteira = lanc.status === 'pago' && !algumMarcado;
          return {
            chave: p.chave, rotulo: p.rotulo, valor: p.valor, vencimento: p.vencimento || lanc.data_vencimento,
            pago: p.pago || vendaInteira, pagoEm: p.pagoEm || (vendaInteira ? lanc.data_pagamento : null),
            tipo: 'plano' as const, lanc, origem: p.origem, pagoPelaAsaas: p.pagoPelaAsaas, vendaInteira: vendaInteira && !p.pago,
            boletoUrl: p.boletoUrl,
          };
        });
      } else return;
      const principal = lancs[0];
      lancs.forEach(l => agrupados.add(l.id));
      const titulo = lead?.empresa
        ? `${lead.empresa} — OS LD-${String(leadId).padStart(4, '0')}`
        : principal.titulo.replace(/\s*-\s*(Entrada|Parcela|Saldo|Complemento).*$/i, '');
      grupos.push({ leadId, titulo, unidade: principal.unidade, lancPrincipal: principal, parcelas });
    });
    return { gruposVenda: grupos, lancsAgrupados: agrupados };
  }, [entradas, leadsPlano]);

  const marcarParcelaPlano = async (g: GrupoVenda, p: ParcelaLinha, data: string | null) => {
    const lead = leadsPlano[g.leadId];
    if (!lead) return;
    setSalvando(`${g.leadId}:${p.chave}`);
    const pagas = { ...(lead.parcelas_pagas && typeof lead.parcelas_pagas === 'object' ? lead.parcelas_pagas : {}) };
    if (data) pagas[p.chave] = data; else delete pagas[p.chave];
    const { error } = await supabase.from('leads').update({ parcelas_pagas: pagas }).eq('id', g.leadId);
    if (error) { setSalvando(null); alert('Erro ao salvar: ' + error.message); return; }
    const novoLead = { ...lead, parcelas_pagas: pagas };
    setLeadsPlano(prev => ({ ...prev, [g.leadId]: novoLead }));
    // Lançamento da venda acompanha: tudo pago -> pago (data do último pagamento); senão pendente.
    const plano = planoPagamento(novoLead);
    const tudoPago = plano.length > 0 && plano.every(x => x.pago);
    const lanc = g.lancPrincipal;
    if (tudoPago && lanc.status !== 'pago') {
      const ultima = plano.map(x => x.pagoEm || '').filter(Boolean).sort().pop() || data || hoje;
      await supabase.from('lancamentos').update({ status: 'pago', data_pagamento: ultima }).eq('id', lanc.id);
      setEntradas(prev => prev.map(d => d.id === lanc.id ? { ...d, status: 'pago', data_pagamento: ultima } : d));
    } else if (!tudoPago && lanc.status === 'pago') {
      await supabase.from('lancamentos').update({ status: 'pendente', data_pagamento: null }).eq('id', lanc.id);
      setEntradas(prev => prev.map(d => d.id === lanc.id ? { ...d, status: 'pendente', data_pagamento: null } : d));
    }
    setSalvando(null);
  };

  const [buscaEntrada, setBuscaEntrada] = useState('');
  const confereBusca = (t: string) => !buscaEntrada.trim() || t.toLowerCase().includes(buscaEntrada.trim().toLowerCase());
  // Linhas avulsas (lançamento que não é de venda agrupada) com vencimento no mês.
  const entradasDoMes = useMemo(
    () => entradas
      .filter(d => !lancsAgrupados.has(d.id))
      .filter(d => d.data_vencimento?.substring(0, 7) === mesEntradas)
      .filter(d => !filtroUnidade || d.unidade === filtroUnidade)
      .filter(d => confereBusca(d.titulo)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [entradas, lancsAgrupados, mesEntradas, filtroUnidade, buscaEntrada]
  );
  // Vendas com alguma parcela vencendo no mês — a linha da venda abre em todas as parcelas.
  const vendasDoMes = useMemo(
    () => gruposVenda
      .filter(g => g.parcelas.some(p => p.vencimento?.substring(0, 7) === mesEntradas))
      .filter(g => !filtroUnidade || g.unidade === filtroUnidade)
      .filter(g => confereBusca(g.titulo))
      .sort((a, b) => {
        const pa = a.parcelas.find(p => p.vencimento?.substring(0, 7) === mesEntradas)?.vencimento || '';
        const pb = b.parcelas.find(p => p.vencimento?.substring(0, 7) === mesEntradas)?.vencimento || '';
        return pa.localeCompare(pb);
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [gruposVenda, mesEntradas, filtroUnidade, buscaEntrada]
  );
  const parcelasDoMes = vendasDoMes.flatMap(g => g.parcelas.filter(p => p.vencimento?.substring(0, 7) === mesEntradas));
  const totalEntradasMes = entradasDoMes.reduce((s, d) => s + (Number(d.valor) || 0), 0) + parcelasDoMes.reduce((s, p) => s + p.valor, 0);
  const totalEntradasRecebidas = entradasDoMes.filter(d => d.status === 'pago').reduce((s, d) => s + (Number(d.valor) || 0), 0)
    + parcelasDoMes.filter(p => p.pago).reduce((s, p) => s + p.valor, 0);
  const totalEntradasPendentes = totalEntradasMes - totalEntradasRecebidas;

  const marcarEntradaPaga = async (id: number, data: string) => {
    setSalvando(String(id));
    await supabase.from('lancamentos').update({ status: 'pago', data_pagamento: data }).eq('id', id);
    setEntradas(prev => prev.map(d => d.id === id ? { ...d, status: 'pago', data_pagamento: data } : d));
    setSalvando(null);
  };

  const estornarEntradaPaga = async (id: number) => {
    setSalvando(String(id));
    await supabase.from('lancamentos').update({ status: 'pendente', data_pagamento: null }).eq('id', id);
    setEntradas(prev => prev.map(d => d.id === id ? { ...d, status: 'pendente', data_pagamento: null } : d));
    setSalvando(null);
  };

  // Detalhe de pagamento da venda (clicar num lançamento de "Contas a Receber") — mostra,
  // quando o lançamento tem uma venda ligada (lead_id, ou "LD-XXXX" no título pros
  // lançamentos antigos sem essa coluna), as parcelas/boletos reais gerados via Pulse
  // (leads.cobrancas_manuais) com o status de cada um: pago, atrasado ou no prazo — não só
  // o status único e genérico do lançamento inteiro.
  const [detalhePagamento, setDetalhePagamento] = useState<Despesa | null>(null);
  const [detalheLeadPagamento, setDetalheLeadPagamento] = useState<any>(null);
  const [carregandoDetalhePagamento, setCarregandoDetalhePagamento] = useState(false);

  const abrirDetalhePagamento = async (d: Despesa) => {
    setDetalhePagamento(d);
    setDetalheLeadPagamento(null);
    setCarregandoDetalhePagamento(true);
    const leadId = d.lead_id || Number(d.titulo.match(/LD-(\d+)/)?.[1]) || null;
    if (leadId) {
      const { data } = await supabase.from('leads')
        .select('id, empresa, telefone, cnpj, valor_total, cobrancas_manuais, parcelas_detalhe, valor_entrada, forma_pagamento_entrada, parcelas, vencimento, forma_pagamento')
        .eq('id', leadId).single();
      setDetalheLeadPagamento(data || null);
    }
    setCarregandoDetalhePagamento(false);
  };

  // "Vence hoje / amanhã / em N dias" nos próximos dias, antes de virar "Atrasado".
  const statusPrazo = (venc: string | null | undefined, atrasadoLabel: string) => {
    if (!venc) return { label: 'Sem vencimento', cls: 'text-slate-400 bg-white/5' };
    if (venc < hoje) return { label: `${atrasadoLabel} · ${-diasAte(venc, hoje)}d`, cls: 'text-red-400 bg-red-500/10' };
    const dias = diasAte(venc, hoje);
    if (dias === 0) return { label: 'Vence hoje', cls: 'text-orange-300 bg-orange-500/15 ring-1 ring-orange-500/30' };
    if (dias <= DIAS_AVISO_VENCIMENTO) return { label: dias === 1 ? 'Vence amanhã' : `Vence em ${dias} dias`, cls: 'text-amber-300 bg-amber-500/15' };
    return { label: 'No prazo', cls: 'text-emerald-300/80 bg-emerald-500/5' };
  };
  const statusCobrancaInfo = (c: any) => {
    if (c.cancelada) return { label: 'Cancelada', cls: 'text-slate-500 bg-slate-500/10' };
    if (c.pago) return { label: 'Pago', cls: 'text-emerald-400 bg-emerald-500/10' };
    return statusPrazo(c.vencimento, 'Atrasada');
  };
  const statusLancamentoInfo = (d: Despesa) => {
    if (d.status === 'pago') return { label: 'Pago', cls: 'text-emerald-400 bg-emerald-500/10' };
    return statusPrazo(d.data_vencimento, 'Atrasado');
  };

  // Aviso do topo: vencidas e vencendo (a pagar e a receber, incluindo boletos das vendas).
  const resumoVenc = useMemo(() => resumirVencimentos({
    pagar: despesas, receber: entradas,
    cobrancas: leadsComCobranca.flatMap(l => (Array.isArray(l.cobrancas_manuais) ? l.cobrancas_manuais : [])),
    hoje,
  }), [despesas, entradas, leadsComCobranca, hoje]);

  const excluirDespesa = async (id: number) => {
    if (!confirm('Excluir esta despesa?')) return;
    setSalvando(String(id));
    await supabase.from('lancamentos').delete().eq('id', id);
    setDespesas(prev => prev.filter(d => d.id !== id));
    setSalvando(null);
  };

  // --- DRE + Fluxo de Caixa ---
  const [receitas, setReceitas] = useState<{ valor: number; data_vencimento: string; status: string }[]>([]);
  const [anoDRE, setAnoDRE] = useState(() => new Date().getFullYear());

  useEffect(() => {
    if (perfil?.empresa_id) carregarReceitas();
  }, [perfil?.empresa_id]);

  const carregarReceitas = async () => {
    const { data } = await supabase
      .from('lancamentos')
      .select('valor, data_vencimento, status')
      .eq('empresa_id', perfil?.empresa_id)
      .eq('tipo', 'entrada');
    setReceitas(data || []);
  };

  const MESES_LABEL = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

  const dreMensal = useMemo(() => {
    return MESES_LABEL.map((label, i) => {
      const chave = `${anoDRE}-${String(i + 1).padStart(2, '0')}`;
      const receita = receitas.filter(r => r.data_vencimento?.substring(0, 7) === chave).reduce((s, r) => s + (Number(r.valor) || 0), 0);
      const despesa = despesas.filter(d => d.data_vencimento?.substring(0, 7) === chave).reduce((s, d) => s + (Number(d.valor) || 0), 0);
      return { label, receita, despesa, resultado: receita - despesa };
    });
  }, [receitas, despesas, anoDRE]);

  const dreAno = useMemo(() => {
    const receita = dreMensal.reduce((s, m) => s + m.receita, 0);
    const despesa = dreMensal.reduce((s, m) => s + m.despesa, 0);
    return { receita, despesa, resultado: receita - despesa, margem: receita > 0 ? ((receita - despesa) / receita) * 100 : 0 };
  }, [dreMensal]);

  // Fluxo de caixa projetado — próximos 6 meses: entradas ainda não pagas com
  // vencimento no mês + despesas já lançadas no mês + despesas recorrentes que
  // ainda não têm um lançamento criado naquele mês específico (projeta o mesmo
  // valor pra frente, já que recorrência não gera linha nova sozinha ainda).
  const fluxoProjetado = useMemo(() => {
    const hojeD = new Date();
    const despesasRecorrentes = despesas.filter(d => d.recorrente);
    const meses: { chave: string; label: string; entradas: number; saidas: number; saldo: number; acumulado: number }[] = [];
    let acumulado = 0;
    for (let i = 0; i < 6; i++) {
      const d = new Date(hojeD.getFullYear(), hojeD.getMonth() + i, 1);
      const chave = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const label = d.toLocaleDateString('pt-BR', { month: 'short', year: '2-digit' }).replace('.', '');

      const entradasMes = receitas
        .filter(r => r.status !== 'pago' && r.data_vencimento?.substring(0, 7) === chave)
        .reduce((s, r) => s + (Number(r.valor) || 0), 0);

      const despesasLancadasMes = despesas.filter(dd => dd.data_vencimento?.substring(0, 7) === chave);
      const saidasLancadas = despesasLancadasMes.reduce((s, dd) => s + (Number(dd.valor) || 0), 0);

      const titulosJaLancados = new Set(despesasLancadasMes.map(dd => dd.titulo));
      const recorrentesProjetadas = despesasRecorrentes
        .filter(dd => !titulosJaLancados.has(dd.titulo))
        .reduce((s, dd) => s + (Number(dd.valor) || 0), 0);

      const saidasMes = saidasLancadas + recorrentesProjetadas;
      const saldo = entradasMes - saidasMes;
      acumulado += saldo;
      meses.push({ chave, label, entradas: entradasMes, saidas: saidasMes, saldo, acumulado });
    }
    return meses;
  }, [receitas, despesas]);

  const carregarLeads = async () => {
    setLoading(true);
    const { data: leadsData } = await supabase
      .from('leads')
      .select('id, empresa, valor_total, status, unidade, contrato_inicio, contrato_fim, data_pagamento, created_at, telefone, atividades, client_id')
      .eq('empresa_id', perfil?.empresa_id)
      .eq('status', 'ganho')
      .not('contrato_fim', 'is', null)
      .order('contrato_fim', { ascending: true })
      .limit(1000);

    // Busca CNPJs dos clientes vinculados
    const clientIds = [...new Set((leadsData || []).map(l => l.client_id).filter(Boolean))];
    let cnpjMap: Record<string, string> = {};
    if (clientIds.length > 0) {
      const { data: clientesData } = await supabase
        .from('clientes')
        .select('id, cnpj')
        .in('id', clientIds);
      cnpjMap = (clientesData || []).reduce((acc, c) => ({ ...acc, [c.id]: c.cnpj }), {});
    }

    const leads = (leadsData || []).map(l => ({
      ...l,
      cnpj: l.client_id ? (cnpjMap[l.client_id] || null) : null,
    }));

    setLeads(leads as LeadFinance[]);
    setLoading(false);
  };

  const inadimplentes = useMemo(() => {
    return leads
      .filter(l => l.contrato_fim != null && l.contrato_fim < hoje)
      .map(l => ({ ...l, diasVencido: Math.floor((Date.now() - new Date((l.contrato_fim as string) + 'T00:00:00').getTime()) / 86400000) }))
      .filter(l => l.diasVencido >= Number(filtroDias))
      .filter(l => !filtroUnidade || l.unidade === filtroUnidade);
  }, [leads, hoje, filtroDias, filtroUnidade]);

  const vencendoBreve = useMemo(() => {
    return leads
      .filter(l => {
        if (!l.contrato_fim) return false;
        const dias = Math.floor((new Date(l.contrato_fim + 'T00:00:00').getTime() - Date.now()) / 86400000);
        return dias >= 0 && dias <= 30;
      })
      .map(l => ({ ...l, diasRestantes: Math.floor((new Date((l.contrato_fim as string) + 'T00:00:00').getTime() - Date.now()) / 86400000) }))
      .filter(l => !filtroUnidade || l.unidade === filtroUnidade)
      .sort((a, b) => a.diasRestantes - b.diasRestantes);
  }, [leads, filtroUnidade]);

  const [anoMes] = mesConciliacao.split('-');
  const conciliacaoLeads = useMemo(() => {
    return leads.filter(l => {
      const cf = l.contrato_fim?.substring(0, 7);
      const ci = l.contrato_inicio?.substring(0, 7);
      return cf === mesConciliacao || ci === mesConciliacao;
    });
  }, [leads, mesConciliacao]);

  const totalInadimplente = inadimplentes.reduce((s, l) => s + (l.valor_total || 0), 0);
  const totalContratos = leads.filter(l => l.contrato_fim != null && l.contrato_fim >= hoje).length;
  const taxaInadimplencia = leads.length > 0 ? Math.round((inadimplentes.length / leads.length) * 100) : 0;

  const totalEsperado = conciliacaoLeads.reduce((s, l) => s + (l.valor_total || 0), 0);
  const totalRecebido = conciliacaoLeads.filter(l => l.data_pagamento).reduce((s, l) => s + (l.valor_total || 0), 0);
  const totalPendente = totalEsperado - totalRecebido;

  const darBaixa = async (id: string) => {
    setSalvando(id);
    const lead = leads.find(l => l.id === id);
    const novoPagamento: Atividade = {
      id: Date.now(),
      tipo: 'pagamento',
      descricao: `Pagamento registrado: R$ ${(lead?.valor_total || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })} em ${new Date().toLocaleDateString('pt-BR')}`,
      created_at: new Date().toISOString(),
    };
    const atividadesAtualizadas = [novoPagamento, ...(Array.isArray(lead?.atividades) ? lead.atividades : [])];
    await supabase.from('leads').update({ data_pagamento: hoje, atividades: atividadesAtualizadas }).eq('id', id);
    setLeads(prev => prev.map(l => l.id === id ? { ...l, data_pagamento: hoje, atividades: atividadesAtualizadas } : l));
    setSalvando(null);
  };

  const estornarBaixa = async (id: string) => {
    setSalvando(id);
    await supabase.from('leads').update({ data_pagamento: null }).eq('id', id);
    setLeads(prev => prev.map(l => l.id === id ? { ...l, data_pagamento: null } : l));
    setSalvando(null);
  };

  const renovarContrato = async (id: string, contrato_fim: string) => {
    const novaData = new Date(contrato_fim + 'T00:00:00');
    novaData.setFullYear(novaData.getFullYear() + 1);
    const novaDataStr = novaData.toISOString().substring(0, 10);
    setSalvando(id);
    await supabase.from('leads').update({ contrato_fim: novaDataStr, data_pagamento: null }).eq('id', id);
    setLeads(prev => prev.map(l => l.id === id ? { ...l, contrato_fim: novaDataStr, data_pagamento: null } : l));
    setSalvando(null);
  };

  const enviarWhatsAppCobranca = (l: LeadFinance & { diasVencido?: number; diasRestantes?: number }) => {
    if (!l.telefone) return alert('Telefone não cadastrado neste associado.');
    const venceu = l.contrato_fim ? new Date(l.contrato_fim + 'T00:00:00').toLocaleDateString('pt-BR') : '';
    const msg = l.diasVencido != null
      ? `Olá *${l.empresa}*! 👋%0A%0AAqui é a equipe da *${CDL.nome}*.%0A%0ASua anuidade de associação *venceu há ${l.diasVencido} dia${l.diasVencido !== 1 ? 's' : ''}* (em ${venceu}).%0A%0APara manter seus benefícios ativos, entre em contato para regularizar sua situação.%0A%0A_${CDL.nome} · ${CDL.sub}_`
      : `Olá *${l.empresa}*! 👋%0A%0AAqui é a equipe da *${CDL.nome}*.%0A%0APassamos para lembrar que sua anuidade de associação *vence em ${l.diasRestantes} dia${l.diasRestantes !== 1 ? 's' : ''}* (${venceu}).%0A%0AQualquer dúvida, estamos à disposição! 😊%0A%0A_${CDL.nome} · ${CDL.sub}_`;
    window.open(`https://wa.me/55${l.telefone.replace(/\D/g, '')}?text=${msg}`, '_blank');
  };

  const getHistoricoPagamentos = (l: LeadFinance) =>
    (l.atividades || []).filter(a => a.tipo === 'pagamento');

  const [expandedHistory, setExpandedHistory] = useState<string | null>(null);

  // --- Cobrança Asaas ---
  const [cobrancaLead, setCobrancaLead] = useState<LeadFinance | null>(null);
  const [cobrancaTipo, setCobrancaTipo] = useState<'PIX' | 'BOLETO'>('PIX');
  const [cobrancaCpfCnpj, setCobrancaCpfCnpj] = useState('');
  const [cobrancaEmail, setCobrancaEmail] = useState('');
  const [cobrancaVencimento, setCobrancaVencimento] = useState('');
  const [cobrancaLoading, setCobrancaLoading] = useState(false);
  const [cobrancaErro, setCobrancaErro] = useState<string | null>(null);
  const [cobrancaResultado, setCobrancaResultado] = useState<any>(null);
  const [copiado, setCopiado] = useState(false);

  const abrirCobranca = (lead: LeadFinance) => {
    setCobrancaLead(lead);
    setCobrancaTipo('PIX');
    setCobrancaCpfCnpj(lead.cnpj || '');
    setCobrancaEmail('');
    setCobrancaVencimento(lead.contrato_fim || new Date(Date.now() + 7 * 86400000).toISOString().substring(0, 10));
    setCobrancaErro(null);
    setCobrancaResultado(null);
  };

  const gerarCobranca = async () => {
    if (!cobrancaLead) return;
    setCobrancaLoading(true);
    setCobrancaErro(null);
    setCobrancaResultado(null);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error('Sessão expirada.');
      const res = await fetch('/api/financeiro/cobranca', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${session.access_token}` },
        body: JSON.stringify({
          leadId: cobrancaLead.id,
          nome: cobrancaLead.empresa,
          cpfCnpj: cobrancaCpfCnpj,
          email: cobrancaEmail || undefined,
          valor: cobrancaLead.valor_total,
          vencimento: cobrancaVencimento,
          tipo: cobrancaTipo,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.erro || 'Erro ao gerar cobrança.');
      setCobrancaResultado(json);
    } catch (e: any) {
      setCobrancaErro(e.message);
    } finally {
      setCobrancaLoading(false);
    }
  };

  const copiar = (texto: string) => {
    navigator.clipboard.writeText(texto);
    setCopiado(true);
    setTimeout(() => setCopiado(false), 2000);
  };

  // --- Emissão manual de NFS-e ---
  const [nfseLead, setNfseLead] = useState<LeadFinance | null>(null);
  const [nfsePaymentId, setNfsePaymentId] = useState<string | null>(null);
  const [nfseCpfCnpj, setNfseCpfCnpj] = useState('');
  const [nfseLoading, setNfseLoading] = useState(false);
  const [nfseErro, setNfseErro] = useState<string | null>(null);
  const [nfseResultado, setNfseResultado] = useState<any>(null);

  const abrirNfse = (lead: LeadFinance, paymentId?: string) => {
    setNfseLead(lead);
    setNfsePaymentId(paymentId || null);
    setNfseCpfCnpj(lead.cnpj || '');
    setNfseErro(null);
    setNfseResultado(null);
  };

  const emitirNfse = async () => {
    if (!nfseLead) return;
    setNfseLoading(true);
    setNfseErro(null);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error('Sessão expirada.');
      const res = await fetch('/api/financeiro/nfse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${session.access_token}` },
        body: JSON.stringify({
          empresaId: perfil?.empresa_id,
          nome: nfseLead.empresa,
          cpfCnpj: nfseCpfCnpj,
          valor: nfseLead.valor_total,
          dataEfetiva: new Date().toISOString().substring(0, 10),
          asaasPaymentId: nfsePaymentId || undefined,
          leadId: nfseLead.id,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.erro || 'Erro ao emitir nota fiscal.');
      setNfseResultado(json);
    } catch (e: any) {
      setNfseErro(e.message);
    } finally {
      setNfseLoading(false);
    }
  };

  const filtrosAtivos = filtroUnidade || filtroDias !== '0';

  return (
    <div className="md:p-8 pb-20 text-white">
      <header className="mb-4 md:mb-6 flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h1 className="text-2xl md:text-4xl font-black tracking-tighter uppercase italic text-[var(--cor-primaria)] flex items-center gap-2 md:gap-3">
            <DollarSign className="w-6 h-6 md:w-8 md:h-8"/> Financeiro
          </h1>
          <p className="hidden md:block text-slate-500 text-xs font-bold uppercase tracking-widest mt-1">
            {isCDL ? 'Anuidades · Inadimplência · Conciliação' : 'Inadimplência e conciliação de contratos'}
          </p>
        </div>
      </header>

      {/* Aviso de vencimentos — aparece em qualquer aba */}
      {temAlgo(resumoVenc) && (() => {
        const brl = (v: number) => `R$ ${v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
        const bloco = (titulo: string, l: ResumoLado, abaAlvo: typeof aba) => {
          const total = l.vencidas.qtd + l.hoje.qtd + l.proximas.qtd;
          if (!total) return null;
          return (
            <button onClick={() => setAba(abaAlvo)} className="flex-1 min-w-[240px] text-left rounded-2xl bg-black/20 border border-white/10 hover:border-white/25 px-4 py-3 transition-colors">
              <p className="text-[10px] font-black uppercase tracking-widest text-slate-300 mb-1.5">{titulo}</p>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs font-bold">
                {l.vencidas.qtd > 0 && <span className="text-red-400">{l.vencidas.qtd} vencida{l.vencidas.qtd > 1 ? 's' : ''} · {brl(l.vencidas.valor)}</span>}
                {l.hoje.qtd > 0 && <span className="text-orange-300">{l.hoje.qtd} vence{l.hoje.qtd > 1 ? 'm' : ''} hoje · {brl(l.hoje.valor)}</span>}
                {l.proximas.qtd > 0 && <span className="text-amber-300">{l.proximas.qtd} em até {DIAS_AVISO_VENCIMENTO} dias · {brl(l.proximas.valor)}</span>}
              </div>
            </button>
          );
        };
        const temVencida = resumoVenc.pagar.vencidas.qtd + resumoVenc.receber.vencidas.qtd > 0;
        return (
          <div className={`mb-4 md:mb-5 rounded-2xl border p-3 md:p-4 ${temVencida ? 'bg-red-500/10 border-red-500/30' : 'bg-amber-500/10 border-amber-500/30'}`}>
            <p className={`text-xs font-black uppercase tracking-widest mb-2.5 flex items-center gap-2 ${temVencida ? 'text-red-300' : 'text-amber-300'}`}>
              <AlertTriangle size={14} /> {temVencida ? 'Pagamentos vencidos' : 'Pagamentos vencendo'}
            </p>
            <div className="flex flex-wrap gap-2">
              {bloco('Contas a pagar', resumoVenc.pagar, 'contas_pagar')}
              {bloco('Contas a receber', resumoVenc.receber, 'contas_receber')}
            </div>
          </div>
        );
      })()}

      {/* Abas */}
      <div className="faixa-scroll md:flex-wrap gap-2 mb-4 md:mb-6 border-b border-white/5 pb-3 md:pb-4 -mx-4 px-4 md:mx-0 md:px-0">
        {([
          ['alertas', isCDL ? `Vencendo em Breve (${vencendoBreve.length})` : 'Vencendo em Breve', Bell],
          ['inadimplencia', isCDL ? `Inadimplentes (${inadimplentes.length})` : `Inadimplência (${inadimplentes.length + boletosVencidos.length})`, AlertTriangle],
          ['conciliacao', 'Conciliação', CheckCircle2],
          ['contas_pagar', 'Contas a Pagar', Wallet],
          ['contas_receber', 'Contas a Receber', DollarSign],
          ['dre', 'DRE & Fluxo de Caixa', TrendingUp],
        ] as const).map(([key, label, Icon]) => (
          <button
            key={key}
            onClick={() => setAba(key)}
            className={`flex items-center gap-2 px-3.5 md:px-5 py-2 md:py-2.5 rounded-xl text-[10px] md:text-xs font-black uppercase tracking-widest whitespace-nowrap transition-all ${aba === key ? 'bg-[var(--cor-primaria)] text-[#0B1120]' : 'bg-white/5 text-slate-400 hover:bg-white/10'}`}
          >
            <Icon size={14}/> {label}
          </button>
        ))}
      </div>

      {/* Filtros comuns */}
      <div className="flex flex-wrap items-center gap-2 md:gap-3 mb-4 md:mb-5 bg-[#0F172A] border border-white/10 rounded-2xl p-2.5 md:p-4">
        <Filter size={14} className="text-slate-500"/>
        <select value={filtroUnidade} onChange={e => setFiltroUnidade(e.target.value)} className="bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white text-xs font-bold outline-none">
          <option value="">Todas as unidades</option>
          {unidades.map(u => <option key={u.id} value={u.nome}>{u.nome}</option>)}
        </select>
        {aba === 'inadimplencia' && (
          <select value={filtroDias} onChange={e => setFiltroDias(e.target.value)} className="bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white text-xs font-bold outline-none">
            <option value="0">Todos os vencidos</option>
            <option value="30">+30 dias</option>
            <option value="60">+60 dias</option>
            <option value="90">+90 dias</option>
          </select>
        )}
        {filtrosAtivos && (
          <button onClick={() => { setFiltroUnidade(''); setFiltroDias('0'); }} className="text-slate-500 hover:text-white flex items-center gap-1 text-xs"><X size={12}/> Limpar</button>
        )}
      </div>

      {loading ? (
        <SkeletonPage />
      ) : aba === 'alertas' ? (
        <>
          <div className="grid grid-cols-2 md:grid-cols-3 gap-2 md:gap-4 mb-6 [&>*:first-child]:col-span-2 md:[&>*:first-child]:col-span-1 max-md:[&_h2]:text-lg max-md:[&>*]:p-3.5">
            <div className="bg-yellow-500/10 border border-yellow-500/30 p-5 rounded-2xl">
              <Bell className="text-yellow-400 mb-2" size={20}/>
              <p className="text-[9px] font-black text-yellow-400 uppercase tracking-widest">{isCDL ? 'Anuidades Vencendo' : 'Contratos Vencendo'}</p>
              <h2 className="text-3xl font-black text-white mt-1">{vencendoBreve.length}</h2>
              <p className="text-[10px] text-yellow-400/60 mt-0.5">nos próximos 30 dias</p>
            </div>
            <div className="bg-[#0F172A] border border-white/10 p-5 rounded-2xl">
              <p className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Vencendo em 7 dias</p>
              <h2 className="text-2xl font-black text-orange-400 mt-1">{vencendoBreve.filter(l => l.diasRestantes <= 7).length}</h2>
              <p className="text-[10px] text-slate-500 mt-0.5">atenção imediata</p>
            </div>
            <div className="bg-[#0F172A] border border-white/10 p-5 rounded-2xl">
              <p className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Volume em risco</p>
              <h2 className="text-2xl font-black text-yellow-400 mt-1">R$ {vencendoBreve.reduce((s, l) => s + (l.valor_total || 0), 0).toLocaleString('pt-BR', { minimumFractionDigits: 0 })}</h2>
              <p className="text-[10px] text-slate-500 mt-0.5">potencial de renovação</p>
            </div>
          </div>

          <div className="bg-[#0F172A] border border-white/10 rounded-3xl overflow-hidden">
            <div className="p-5 border-b border-white/5">
              <h3 className="font-black uppercase text-sm text-slate-300">{isCDL ? 'Anuidades Vencendo em Breve' : 'Contratos Vencendo em Breve'} ({vencendoBreve.length})</h3>
            </div>
            {vencendoBreve.length === 0 ? (
              <div className="p-10 text-center">
                <CheckCircle2 size={32} className="text-[var(--cor-primaria)] mx-auto mb-2"/>
                <p className="text-slate-500 text-sm font-bold">Nenhum contrato vencendo nos próximos 30 dias.</p>
              </div>
            ) : (
              <div className="divide-y divide-white/5">
                {vencendoBreve.map(l => (
                  <div key={l.id} className="flex flex-col md:flex-row md:items-center justify-between gap-3 p-4 hover:bg-white/[0.02] transition-colors">
                    <div className="min-w-0">
                      <p className="font-black text-white uppercase truncate">{l.empresa}</p>
                      <div className="flex items-center gap-2 mt-1 flex-wrap">
                        <span className="text-[9px] text-slate-500">{l.unidade}</span>
                        <span className="text-[9px] text-slate-600">Vence: {new Date((l.contrato_fim as string) + 'T00:00:00').toLocaleDateString('pt-BR')}</span>
                        <span className={`text-[9px] font-black px-2 py-0.5 rounded ${l.diasRestantes <= 7 ? 'bg-red-500/20 text-red-400' : l.diasRestantes <= 15 ? 'bg-orange-500/20 text-orange-400' : 'bg-yellow-500/20 text-yellow-400'}`}>
                          {l.diasRestantes}d restantes
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="font-black text-white">R$ {(l.valor_total || 0).toLocaleString('pt-BR', { minimumFractionDigits: 0 })}</span>
                      {isCDL && l.telefone && (
                        <button onClick={() => enviarWhatsAppCobranca(l)} className="bg-green-500/10 hover:bg-green-500/20 border border-green-500/30 text-green-400 px-3 py-1.5 rounded-xl text-[9px] font-black uppercase flex items-center gap-1">
                          <MessageCircle size={10}/> WhatsApp
                        </button>
                      )}
                      <button onClick={() => abrirCobranca(l)} className="bg-blue-500/10 hover:bg-blue-500/20 border border-blue-500/30 text-blue-400 px-3 py-1.5 rounded-xl text-[9px] font-black uppercase flex items-center gap-1">
                        <Zap size={10}/> Cobrar
                      </button>
                      <button onClick={() => abrirNfse(l)} className="bg-purple-500/10 hover:bg-purple-500/20 border border-purple-500/30 text-purple-400 px-3 py-1.5 rounded-xl text-[9px] font-black uppercase flex items-center gap-1">
                        <FileText size={10}/> NFS-e
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      ) : aba === 'inadimplencia' ? (
        <>
          <div className="grid grid-cols-2 md:grid-cols-3 gap-2 md:gap-4 mb-6 [&>*:first-child]:col-span-2 md:[&>*:first-child]:col-span-1 max-md:[&_h2]:text-lg max-md:[&>*]:p-3.5">
            <div className="bg-red-500/10 border border-red-500/30 p-5 rounded-2xl">
              <AlertTriangle className="text-red-500 mb-2" size={20}/>
              <p className="text-[9px] font-black text-red-400 uppercase tracking-widest">Taxa de Inadimplência</p>
              <h2 className="text-3xl font-black text-white mt-1">{taxaInadimplencia}%</h2>
              <p className="text-[10px] text-red-400/60 mt-0.5">{inadimplentes.length} {isCDL ? 'anuidades vencidas' : 'contratos vencidos'}</p>
            </div>
            <div className="bg-[#0F172A] border border-white/10 p-5 rounded-2xl">
              <p className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Volume Inadimplente</p>
              <h2 className="text-2xl font-black text-red-400 mt-1">R$ {totalInadimplente.toLocaleString('pt-BR', { minimumFractionDigits: 0 })}</h2>
              <p className="text-[10px] text-slate-500 mt-0.5">potencial de renovação</p>
            </div>
            <div className="bg-[#0F172A] border border-white/10 p-5 rounded-2xl">
              <p className="text-[9px] font-black text-slate-500 uppercase tracking-widest">{isCDL ? 'Associados Adimplentes' : 'Contratos Ativos'}</p>
              <h2 className="text-2xl font-black text-[var(--cor-primaria)] mt-1">{totalContratos}</h2>
              <p className="text-[10px] text-slate-500 mt-0.5">{isCDL ? 'anuidade em dia' : 'vencimento futuro'}</p>
            </div>
          </div>

          <div className="bg-[#0F172A] border border-white/10 rounded-3xl overflow-hidden">
            <div className="p-5 border-b border-white/5">
              <h3 className="font-black uppercase text-sm text-slate-300">{isCDL ? 'Anuidades Vencidas' : 'Contratos Vencidos'} ({inadimplentes.length})</h3>
            </div>
            {inadimplentes.length === 0 ? (
              <div className="p-10 text-center">
                <CheckCircle2 size={32} className="text-[var(--cor-primaria)] mx-auto mb-2"/>
                <p className="text-slate-500 text-sm font-bold">Nenhum contrato vencido com os filtros atuais.</p>
              </div>
            ) : (
              <div className="divide-y divide-white/5">
                {inadimplentes.map(l => (
                  <div key={l.id}>
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 p-4 hover:bg-white/[0.02] transition-colors">
                      <div className="min-w-0">
                        <p className="font-black text-white uppercase truncate">{l.empresa}</p>
                        <div className="flex items-center gap-2 mt-1 flex-wrap">
                          <span className="text-[9px] text-slate-500">{l.unidade}</span>
                          <span className="text-[9px] text-slate-600">Venceu: {new Date((l.contrato_fim as string) + 'T00:00:00').toLocaleDateString('pt-BR')}</span>
                          <span className={`text-[9px] font-black px-2 py-0.5 rounded ${l.diasVencido > 90 ? 'bg-red-500/20 text-red-400' : l.diasVencido > 30 ? 'bg-orange-500/20 text-orange-400' : 'bg-yellow-500/20 text-yellow-400'}`}>
                            {l.diasVencido}d atraso
                          </span>
                          {getHistoricoPagamentos(l).length > 0 && (
                            <button onClick={() => setExpandedHistory(expandedHistory === l.id ? null : l.id)} className="text-[9px] font-black text-slate-500 hover:text-white flex items-center gap-0.5">
                              <History size={9}/> {getHistoricoPagamentos(l).length} pgto{getHistoricoPagamentos(l).length > 1 ? 's' : ''}
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0 flex-wrap">
                        <span className="font-black text-white">R$ {(l.valor_total || 0).toLocaleString('pt-BR', { minimumFractionDigits: 0 })}</span>
                        {isCDL && l.telefone && (
                          <button onClick={() => enviarWhatsAppCobranca(l)} className="bg-green-500/10 hover:bg-green-500/20 border border-green-500/30 text-green-400 px-3 py-1.5 rounded-xl text-[9px] font-black uppercase flex items-center gap-1">
                            <MessageCircle size={10}/> WhatsApp
                          </button>
                        )}
                        <button onClick={() => abrirCobranca(l)} className="bg-blue-500/10 hover:bg-blue-500/20 border border-blue-500/30 text-blue-400 px-3 py-1.5 rounded-xl text-[9px] font-black uppercase flex items-center gap-1">
                          <Zap size={10}/> Cobrar
                        </button>
                        <button
                          onClick={() => renovarContrato(l.id, l.contrato_fim as string)}
                          disabled={salvando === l.id}
                          className="bg-[rgb(var(--cor-primaria-rgb)/10%)] hover:bg-[rgb(var(--cor-primaria-rgb)/20%)] border border-[rgb(var(--cor-primaria-rgb)/30%)] text-[var(--cor-primaria)] px-3 py-1.5 rounded-xl text-[9px] font-black uppercase flex items-center gap-1"
                        >
                          {salvando === l.id ? <Loader2 size={10} className="animate-spin"/> : <RefreshCw size={10}/>}
                          {isCDL ? 'Renovar Anuidade' : 'Renovar +1 ano'}
                        </button>
                      </div>
                    </div>
                    {expandedHistory === l.id && (
                      <div className="bg-black/20 border-t border-white/5 px-4 py-3">
                        <p className="text-[9px] font-black text-slate-500 uppercase tracking-widest mb-2">Histórico de Pagamentos</p>
                        <div className="space-y-1">
                          {getHistoricoPagamentos(l).map(p => (
                            <p key={p.id} className="text-[10px] text-slate-400">{new Date(p.created_at).toLocaleDateString('pt-BR')} — {p.descricao}</p>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Boletos/Pix vencidos (Pulse) — vendas avulsas cobradas via Asaas, sem
          contrato_fim, então nunca apareciam no bloco de contratos vencidos acima. */}
          <div className="bg-[#0F172A] border border-white/10 rounded-3xl overflow-hidden mt-6">
            <div className="p-5 border-b border-white/5 flex items-center justify-between flex-wrap gap-2">
              <div>
                <h3 className="font-black uppercase text-sm text-slate-300">Boletos/Pix Vencidos ({boletosVencidos.length})</h3>
                <p className="text-slate-500 text-[10px] font-bold uppercase tracking-widest mt-0.5">Cobranças geradas em vendas (Pulse) vencidas e ainda não pagas</p>
              </div>
              {totalBoletosVencidos > 0 && <span className="font-black text-red-400 text-lg">R$ {totalBoletosVencidos.toLocaleString('pt-BR', { minimumFractionDigits: 0 })}</span>}
            </div>
            {loadingBoletosVencidos ? (
              <div className="p-10 text-center"><Loader2 className="animate-spin text-slate-600 mx-auto" size={28}/></div>
            ) : boletosVencidos.length === 0 ? (
              <div className="p-10 text-center">
                <CheckCircle2 size={32} className="text-[var(--cor-primaria)] mx-auto mb-2"/>
                <p className="text-slate-500 text-sm font-bold">Nenhum boleto/Pix vencido no momento.</p>
              </div>
            ) : (
              <div className="divide-y divide-white/5">
                {boletosVencidos.map((l, i) => (
                  <div key={i} className="flex flex-col md:flex-row md:items-center justify-between gap-3 p-4 hover:bg-white/[0.02] transition-colors">
                    <div className="min-w-0">
                      <p className="font-black text-white uppercase truncate">{l.empresa}</p>
                      <div className="flex items-center gap-2 mt-1 flex-wrap">
                        {l.unidade && <span className="text-[9px] text-slate-500">{l.unidade}</span>}
                        <span className="text-[9px] text-slate-600">{l.tipo}{l.parcela ? ` · parcela ${l.parcela}` : ''} · Venceu {new Date(l.vencimento + 'T00:00:00').toLocaleDateString('pt-BR')}</span>
                        <span className="text-[9px] font-black px-2 py-0.5 rounded bg-red-500/20 text-red-400">{l.diasVencido}d atraso</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 flex-wrap">
                      <span className="font-black text-white">R$ {(l.valor || 0).toLocaleString('pt-BR', { minimumFractionDigits: 0 })}</span>
                      <a href={`/pulse/nova-venda?editarOrcamento=${l.leadId}`} target="_blank" rel="noopener noreferrer" className="bg-white/5 hover:bg-white/10 text-slate-400 px-3 py-1.5 rounded-xl text-[9px] font-black uppercase flex items-center gap-1">
                        <ExternalLink size={10}/> Ver venda
                      </a>
                      <button
                        onClick={() => verificarStatusBoleto(l.leadId, l.asaasPaymentId)}
                        disabled={verificandoBoleto === l.asaasPaymentId}
                        className="bg-blue-500/10 hover:bg-blue-500/20 border border-blue-500/30 text-blue-400 px-3 py-1.5 rounded-xl text-[9px] font-black uppercase flex items-center gap-1"
                      >
                        {verificandoBoleto === l.asaasPaymentId ? <Loader2 size={10} className="animate-spin"/> : <RefreshCw size={10}/>} Verificar
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      ) : aba === 'conciliacao' ? (
        <>
          <div className="flex items-center gap-3 mb-5 bg-[#0F172A] border border-white/10 rounded-2xl p-4">
            <Clock size={14} className="text-slate-500"/>
            <input
              type="month"
              value={mesConciliacao}
              onChange={e => setMesConciliacao(e.target.value)}
              className="bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white text-xs font-bold outline-none"
            />
          </div>

          <div className="grid grid-cols-2 md:grid-cols-3 gap-2 md:gap-4 mb-6 [&>*:first-child]:col-span-2 md:[&>*:first-child]:col-span-1 max-md:[&_h2]:text-lg max-md:[&>*]:p-3.5">
            {[
              { label: 'Esperado', value: totalEsperado, color: 'text-white', bg: 'bg-[#0F172A]' },
              { label: 'Recebido', value: totalRecebido, color: 'text-[var(--cor-primaria)]', bg: 'bg-[rgb(var(--cor-primaria-rgb)/5%)] border-[rgb(var(--cor-primaria-rgb)/20%)]' },
              { label: 'Pendente', value: totalPendente, color: 'text-orange-400', bg: 'bg-orange-500/5 border-orange-500/20' },
            ].map(({ label, value, color, bg }) => (
              <div key={label} className={`${bg} border border-white/10 p-5 rounded-2xl`}>
                <p className="text-[9px] font-black text-slate-500 uppercase tracking-widest">{label}</p>
                <h2 className={`text-2xl font-black mt-1 ${color}`}>R$ {value.toLocaleString('pt-BR', { minimumFractionDigits: 0 })}</h2>
              </div>
            ))}
          </div>

          <div className="bg-[#0F172A] border border-white/10 rounded-3xl overflow-hidden">
            <div className="p-5 border-b border-white/5">
              <h3 className="font-black uppercase text-sm text-slate-300">Lançamentos — {new Date(mesConciliacao + '-01').toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}</h3>
            </div>
            {conciliacaoLeads.length === 0 ? (
              <div className="p-10 text-center">
                <DollarSign size={32} className="text-slate-600 mx-auto mb-2"/>
                <p className="text-slate-500 text-sm font-bold">Nenhum contrato neste mês.</p>
              </div>
            ) : (
              <div className="divide-y divide-white/5">
                {conciliacaoLeads.map(l => (
                  <div key={l.id}>
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 p-4 hover:bg-white/[0.02] transition-colors">
                      <div className="min-w-0">
                        <p className="font-black text-white uppercase truncate">{l.empresa}</p>
                        <div className="flex items-center gap-2 mt-1 flex-wrap">
                          <span className="text-[9px] text-slate-500">{l.unidade}</span>
                          {l.contrato_fim && <span className="text-[9px] text-slate-600">Vence: {new Date(l.contrato_fim + 'T00:00:00').toLocaleDateString('pt-BR')}</span>}
                          {l.data_pagamento && (
                            <span className="text-[9px] font-black bg-[rgb(var(--cor-primaria-rgb)/10%)] text-[var(--cor-primaria)] border border-[rgb(var(--cor-primaria-rgb)/30%)] px-2 py-0.5 rounded">
                              Pago em {new Date(l.data_pagamento + 'T00:00:00').toLocaleDateString('pt-BR')}
                            </span>
                          )}
                          {getHistoricoPagamentos(l).length > 0 && (
                            <button onClick={() => setExpandedHistory(expandedHistory === l.id ? null : l.id)} className="text-[9px] font-black text-slate-500 hover:text-white flex items-center gap-0.5">
                              <History size={9}/> {getHistoricoPagamentos(l).length} pgto{getHistoricoPagamentos(l).length > 1 ? 's' : ''}
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <span className="font-black text-white">R$ {(l.valor_total || 0).toLocaleString('pt-BR', { minimumFractionDigits: 0 })}</span>
                        {l.data_pagamento ? (
                          <button onClick={() => estornarBaixa(l.id)} disabled={salvando === l.id} className="bg-white/5 hover:bg-white/10 text-slate-400 px-3 py-1.5 rounded-xl text-[9px] font-black uppercase flex items-center gap-1">
                            {salvando === l.id ? <Loader2 size={10} className="animate-spin"/> : <X size={10}/>} Estornar
                          </button>
                        ) : (
                          <button onClick={() => darBaixa(l.id)} disabled={salvando === l.id} className="bg-[rgb(var(--cor-primaria-rgb)/10%)] hover:bg-[rgb(var(--cor-primaria-rgb)/20%)] border border-[rgb(var(--cor-primaria-rgb)/30%)] text-[var(--cor-primaria)] px-3 py-1.5 rounded-xl text-[9px] font-black uppercase flex items-center gap-1">
                            {salvando === l.id ? <Loader2 size={10} className="animate-spin"/> : <CheckCircle2 size={10}/>} Dar Baixa
                          </button>
                        )}
                      </div>
                    </div>
                    {expandedHistory === l.id && (
                      <div className="bg-black/20 border-t border-white/5 px-4 py-3">
                        <p className="text-[9px] font-black text-slate-500 uppercase tracking-widest mb-2">Histórico de Pagamentos</p>
                        <div className="space-y-1">
                          {getHistoricoPagamentos(l).map(p => (
                            <p key={p.id} className="text-[10px] text-slate-400">{new Date(p.created_at).toLocaleDateString('pt-BR')} — {p.descricao}</p>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      ) : aba === 'contas_pagar' ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
            <div className="flex items-center gap-3 bg-[#0F172A] border border-white/10 rounded-2xl p-4">
              <Clock size={14} className="text-slate-500"/>
              <input
                type="month"
                value={mesDespesas}
                onChange={e => setMesDespesas(e.target.value)}
                className="bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white text-xs font-bold outline-none"
              />
            </div>
            <button onClick={() => setFormDespesaAberto(true)} className="bg-[var(--cor-primaria)] hover:bg-[#16A34A] text-[#0B1120] px-5 py-2.5 rounded-xl text-xs font-black uppercase tracking-widest flex items-center gap-2">
              <Plus size={14}/> Nova Despesa
            </button>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-3 gap-2 md:gap-3 mb-4 [&>*:first-child]:col-span-2 md:[&>*:first-child]:col-span-1 max-md:[&_h2]:text-lg max-md:[&>*]:p-3.5">
            <div className="bg-[#0F172A] border border-white/10 p-4 rounded-2xl">
              <p className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Total do mês</p>
              <h2 className="text-xl font-black text-white mt-1">R$ {totalDespesasMes.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</h2>
            </div>
            <div className="bg-red-500/5 border border-red-500/20 p-4 rounded-2xl">
              <p className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Pendente</p>
              <h2 className="text-xl font-black text-red-400 mt-1">R$ {totalDespesasPendentes.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</h2>
            </div>
            <div className="bg-[rgb(var(--cor-primaria-rgb)/5%)] border border-[rgb(var(--cor-primaria-rgb)/20%)] p-4 rounded-2xl">
              <p className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Pago</p>
              <h2 className="text-xl font-black text-[var(--cor-primaria)] mt-1">R$ {totalDespesasPagas.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</h2>
            </div>
          </div>

          <div className="bg-[#0F172A] border border-white/10 rounded-3xl overflow-hidden">
            <div className="px-4 py-3 border-b border-white/5">
              <h3 className="font-black uppercase text-xs tracking-wide text-slate-300">Despesas — {new Date(mesDespesas + '-01').toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}</h3>
            </div>
            {loadingDespesas ? (
              <div className="p-10 text-center"><Loader2 className="animate-spin text-slate-600 mx-auto" size={28}/></div>
            ) : despesasDoMes.length === 0 ? (
              <div className="p-10 text-center">
                <Wallet size={32} className="text-slate-600 mx-auto mb-2"/>
                <p className="text-slate-500 text-sm font-bold">Nenhuma despesa neste mês.</p>
              </div>
            ) : (
              <div className="divide-y divide-white/5">
                {despesasDoMes.map(d => (
                  <div key={d.id} className="flex flex-col md:flex-row md:items-center justify-between gap-2 md:gap-4 px-4 py-2.5 hover:bg-white/[0.02] transition-colors">
                    <div className="min-w-0">
                      <p className="text-[13px] font-bold text-white uppercase truncate" title={d.titulo}>{d.titulo}</p>
                      <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                        <span className="text-[9px] font-black bg-white/5 text-slate-400 px-2 py-0.5 rounded uppercase">{d.categoria}</span>
                        {d.unidade && <span className="text-[9px] text-slate-500">{d.unidade}</span>}
                        <span className="text-[9px] text-slate-600">Vence: {new Date(d.data_vencimento + 'T00:00:00').toLocaleDateString('pt-BR')}</span>
                        {d.recorrente && <span className="text-[9px] font-black text-blue-400 flex items-center gap-0.5"><Repeat size={9}/> Recorrente</span>}
                        {d.nf_numero && <span title={d.nf_chave_acesso || ''} className="text-[9px] font-black bg-purple-500/10 text-purple-400 px-2 py-0.5 rounded uppercase">NF {d.nf_numero}</span>}
                        {d.data_pagamento && (
                          editandoDataPagoId === d.id ? (
                            <span className="flex items-center gap-1">
                              <input type="date" autoFocus value={dataPagamentoPorLinha[d.id] ?? d.data_pagamento} onChange={e => setDataPagamentoPorLinha(prev => ({ ...prev, [d.id]: e.target.value }))} className="bg-white/5 border border-white/10 rounded-lg px-1.5 py-0.5 text-white text-[9px] font-bold outline-none" />
                              <button onClick={() => corrigirDataPagamento(d.id, dataPagamentoPorLinha[d.id] ?? d.data_pagamento!, 'despesa')} disabled={salvando === String(d.id)} className="text-[var(--cor-primaria)] hover:brightness-110"><CheckCircle2 size={12}/></button>
                              <button onClick={() => setEditandoDataPagoId(null)} className="text-slate-500 hover:text-white"><X size={12}/></button>
                            </span>
                          ) : (
                            <button onClick={() => setEditandoDataPagoId(d.id)} title="Corrigir data de pagamento" className="text-[9px] font-black bg-[rgb(var(--cor-primaria-rgb)/10%)] text-[var(--cor-primaria)] border border-[rgb(var(--cor-primaria-rgb)/30%)] px-2 py-0.5 rounded hover:brightness-110">
                              Pago em {new Date(d.data_pagamento + 'T00:00:00').toLocaleDateString('pt-BR')}
                            </button>
                          )
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="w-28 text-right text-sm font-black text-white tabular-nums">R$ {(d.valor || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                      {d.status === 'pago' ? (
                        <button onClick={() => estornarDespesaPaga(d.id)} disabled={salvando === String(d.id)} className="bg-white/5 hover:bg-white/10 text-slate-400 px-2.5 py-1 rounded-lg text-[9px] font-black uppercase flex items-center gap-1">
                          {salvando === String(d.id) ? <Loader2 size={10} className="animate-spin"/> : <X size={10}/>} Estornar
                        </button>
                      ) : (
                        <>
                          <input type="date" value={dataPagamentoPorLinha[d.id] ?? hoje} onChange={e => setDataPagamentoPorLinha(prev => ({ ...prev, [d.id]: e.target.value }))} className="bg-white/5 border border-white/10 rounded-lg px-2 py-1 text-white text-[10px] font-bold outline-none w-[112px]" />
                          <button onClick={() => marcarDespesaPaga(d.id, dataPagamentoPorLinha[d.id] ?? hoje)} disabled={salvando === String(d.id)} className="bg-[rgb(var(--cor-primaria-rgb)/10%)] hover:bg-[rgb(var(--cor-primaria-rgb)/20%)] border border-[rgb(var(--cor-primaria-rgb)/30%)] text-[var(--cor-primaria)] px-2.5 py-1 rounded-lg text-[9px] font-black uppercase flex items-center gap-1">
                            {salvando === String(d.id) ? <Loader2 size={10} className="animate-spin"/> : <CheckCircle2 size={10}/>} Marcar Paga
                          </button>
                        </>
                      )}
                      <button onClick={() => excluirDespesa(d.id)} className="text-slate-600 hover:text-red-400 p-1"><Trash2 size={14}/></button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {formDespesaAberto && (
            <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4" onClick={() => setFormDespesaAberto(false)}>
              <div className="bg-[#0F172A] border border-white/10 rounded-3xl p-6 w-full max-w-md shadow-2xl" onClick={e => e.stopPropagation()}>
                <div className="flex items-center justify-between mb-5">
                  <h3 className="font-black text-white uppercase italic text-lg">Nova Despesa</h3>
                  <button onClick={() => setFormDespesaAberto(false)} className="text-slate-500 hover:text-white p-1"><X size={18}/></button>
                </div>
                <div className="space-y-3">
                  <div>
                    <label className="text-[9px] font-black text-slate-500 uppercase ml-1">Título / Fornecedor</label>
                    <input value={novaDespesa.titulo} onChange={e => setNovaDespesa(p => ({ ...p, titulo: e.target.value }))} placeholder="Ex: Aluguel sede" className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2.5 text-white text-sm font-bold outline-none focus:border-[var(--cor-primaria)] mt-1" />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-[9px] font-black text-slate-500 uppercase ml-1">Valor</label>
                      <input type="number" value={novaDespesa.valor} onChange={e => setNovaDespesa(p => ({ ...p, valor: e.target.value }))} placeholder="0,00" className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2.5 text-white text-sm font-bold outline-none focus:border-[var(--cor-primaria)] mt-1" />
                    </div>
                    <div>
                      <label className="text-[9px] font-black text-slate-500 uppercase ml-1">Vencimento</label>
                      <input type="date" value={novaDespesa.data_vencimento} onChange={e => setNovaDespesa(p => ({ ...p, data_vencimento: e.target.value }))} className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2.5 text-white text-sm font-bold outline-none focus:border-[var(--cor-primaria)] mt-1" />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-[9px] font-black text-slate-500 uppercase ml-1">Categoria</label>
                      <select value={novaDespesa.categoria} onChange={e => setNovaDespesa(p => ({ ...p, categoria: e.target.value }))} className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2.5 text-white text-sm font-bold outline-none focus:border-[var(--cor-primaria)] mt-1">
                        {CATEGORIAS_DESPESA.map(c => <option key={c} value={c} className="bg-[#0B1120]">{c}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="text-[9px] font-black text-slate-500 uppercase ml-1">Unidade</label>
                      <select value={novaDespesa.unidade} onChange={e => setNovaDespesa(p => ({ ...p, unidade: e.target.value }))} className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2.5 text-white text-sm font-bold outline-none focus:border-[var(--cor-primaria)] mt-1">
                        <option value="">Geral</option>
                        {unidades.map(u => <option key={u.id} value={u.nome} className="bg-[#0B1120]">{u.nome}</option>)}
                      </select>
                    </div>
                  </div>
                  <label className="flex items-center gap-2 text-xs font-bold text-slate-300 mt-1">
                    <input type="checkbox" checked={novaDespesa.recorrente} onChange={e => setNovaDespesa(p => ({ ...p, recorrente: e.target.checked }))} className="accent-[var(--cor-primaria)]" />
                    Despesa recorrente (todo mês)
                  </label>
                  <button onClick={criarDespesa} disabled={salvandoDespesa} className="w-full bg-[var(--cor-primaria)] hover:bg-[#16A34A] text-[#0B1120] py-3 rounded-xl text-xs font-black uppercase tracking-widest flex items-center justify-center gap-2 mt-2 disabled:opacity-60">
                    {salvandoDespesa ? <Loader2 size={14} className="animate-spin"/> : <Plus size={14}/>} Salvar Despesa
                  </button>
                </div>
              </div>
            </div>
          )}
        </>
      ) : aba === 'contas_receber' ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
            <div className="flex items-center gap-3 bg-[#0F172A] border border-white/10 rounded-2xl p-4">
              <Clock size={14} className="text-slate-500"/>
              <input
                type="month"
                value={mesEntradas}
                onChange={e => setMesEntradas(e.target.value)}
                className="bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white text-xs font-bold outline-none"
              />
            </div>
            <div className="flex items-center gap-2 bg-[#0F172A] border border-white/10 rounded-2xl px-4 py-3.5 flex-1 min-w-[200px] max-w-sm">
              <Filter size={14} className="text-slate-500 shrink-0"/>
              <input
                type="text"
                value={buscaEntrada}
                onChange={e => setBuscaEntrada(e.target.value)}
                placeholder="Buscar por cliente..."
                className="bg-transparent text-white text-xs font-bold outline-none w-full placeholder:text-slate-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-3 gap-2 md:gap-4 mb-6 [&>*:first-child]:col-span-2 md:[&>*:first-child]:col-span-1 max-md:[&_h2]:text-lg max-md:[&>*]:p-3.5">
            <div className="bg-[#0F172A] border border-white/10 p-5 rounded-2xl">
              <p className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Total do mês</p>
              <h2 className="text-2xl font-black text-white mt-1">R$ {totalEntradasMes.toLocaleString('pt-BR', { minimumFractionDigits: 0 })}</h2>
            </div>
            <div className="bg-red-500/5 border border-red-500/20 p-5 rounded-2xl">
              <p className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Pendente</p>
              <h2 className="text-2xl font-black text-red-400 mt-1">R$ {totalEntradasPendentes.toLocaleString('pt-BR', { minimumFractionDigits: 0 })}</h2>
            </div>
            <div className="bg-[rgb(var(--cor-primaria-rgb)/5%)] border border-[rgb(var(--cor-primaria-rgb)/20%)] p-5 rounded-2xl">
              <p className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Recebido</p>
              <h2 className="text-2xl font-black text-[var(--cor-primaria)] mt-1">R$ {totalEntradasRecebidas.toLocaleString('pt-BR', { minimumFractionDigits: 0 })}</h2>
            </div>
          </div>

          <div className="bg-[#0F172A] border border-white/10 rounded-3xl overflow-hidden">
            <div className="p-5 border-b border-white/5">
              <h3 className="font-black uppercase text-sm text-slate-300">Recebimentos — {new Date(mesEntradas + '-01').toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}</h3>
            </div>
            {loadingEntradas ? (
              <div className="p-10 text-center"><Loader2 className="animate-spin text-slate-600 mx-auto" size={28}/></div>
            ) : entradasDoMes.length === 0 && vendasDoMes.length === 0 ? (
              <div className="p-10 text-center">
                <DollarSign size={32} className="text-slate-600 mx-auto mb-2"/>
                <p className="text-slate-500 text-sm font-bold">Nenhum recebimento neste mês.</p>
              </div>
            ) : (
              <div className="divide-y divide-white/5">
                {vendasDoMes.map(g => {
                  const aberta = vendasAbertas.has(g.leadId);
                  const doMes = g.parcelas.filter(p => p.vencimento?.substring(0, 7) === mesEntradas);
                  const valorMes = doMes.reduce((s, p) => s + p.valor, 0);
                  const total = g.parcelas.reduce((s, p) => s + p.valor, 0);
                  const recebido = g.parcelas.filter(p => p.pago).reduce((s, p) => s + p.valor, 0);
                  const qtdPagas = g.parcelas.filter(p => p.pago).length;
                  const abertaMes = doMes.filter(p => !p.pago).sort((a, b) => a.vencimento.localeCompare(b.vencimento))[0];
                  const atrasadas = g.parcelas.filter(p => !p.pago && p.vencimento && p.vencimento < hoje);
                  const stMes = abertaMes ? statusPrazo(abertaMes.vencimento, 'Atrasado') : { label: 'Pago', cls: 'text-emerald-400 bg-emerald-500/10' };
                  return (
                    <div key={`venda-${g.leadId}`}>
                      <button type="button" onClick={() => setVendasAbertas(prev => { const n = new Set(prev); if (n.has(g.leadId)) n.delete(g.leadId); else n.add(g.leadId); return n; })}
                        className="w-full text-left flex flex-col md:flex-row md:items-center justify-between gap-3 p-4 hover:bg-white/[0.02] transition-colors">
                        <div className="min-w-0 flex items-start gap-2">
                          <ChevronRight size={16} className={`text-slate-500 mt-0.5 shrink-0 transition-transform ${aberta ? 'rotate-90' : ''}`}/>
                          <div className="min-w-0">
                            <p className="font-black text-white uppercase truncate">{g.titulo}</p>
                            <div className="flex items-center gap-2 mt-1 flex-wrap">
                              {g.unidade && <span className="text-[9px] text-slate-500">{g.unidade}</span>}
                              <span className="text-[9px] text-slate-400 font-bold">{qtdPagas} de {g.parcelas.length} parcelas pagas</span>
                              <span className="text-[9px] text-slate-600">Recebido R$ {recebido.toLocaleString('pt-BR', { minimumFractionDigits: 0 })} de R$ {total.toLocaleString('pt-BR', { minimumFractionDigits: 0 })}</span>
                              {atrasadas.length > 0 && <span className="text-[9px] font-black text-red-400">{atrasadas.length} em atraso</span>}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-3 shrink-0 pl-6 md:pl-0">
                          <span className={`text-[9px] font-black uppercase px-2 py-1 rounded-full ${stMes.cls}`}>{stMes.label}</span>
                          <div className="text-right">
                            <p className="font-black text-white">R$ {valorMes.toLocaleString('pt-BR', { minimumFractionDigits: 0 })}</p>
                            <p className="text-[9px] text-slate-500 font-bold uppercase">no mês</p>
                          </div>
                        </div>
                      </button>
                      {aberta && (
                        <div className="bg-black/20 border-t border-white/5 divide-y divide-white/5">
                          {g.parcelas.map(p => {
                            const chaveSalvando = p.tipo === 'lancamento' ? String(p.lanc!.id) : `${g.leadId}:${p.chave}`;
                            const ocupado = salvando === chaveSalvando;
                            const chaveData = p.tipo === 'lancamento' ? p.lanc!.id : -(g.leadId * 1000 + g.parcelas.indexOf(p) + 1);
                            const st = p.pago ? { label: 'Pago', cls: 'text-emerald-400 bg-emerald-500/10' } : statusPrazo(p.vencimento, 'Atrasado');
                            const noMes = p.vencimento?.substring(0, 7) === mesEntradas;
                            return (
                              <div key={p.chave} className={`flex flex-col md:flex-row md:items-center justify-between gap-2 py-3 pr-4 pl-10 ${noMes ? 'bg-white/[0.02]' : ''}`}>
                                <div className="min-w-0">
                                  <p className={`text-xs font-black uppercase ${noMes ? 'text-white' : 'text-slate-300'}`}>{p.rotulo}</p>
                                  <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                                    <span className="text-[9px] text-slate-500">Vence: {p.vencimento ? new Date(p.vencimento + 'T00:00:00').toLocaleDateString('pt-BR') : '—'}</span>
                                    {p.origem === 'asaas' && !p.pago && (
                                      <span className="text-[9px] font-black bg-sky-500/10 text-sky-300 px-2 py-0.5 rounded uppercase" title="Quando o cliente pagar o boleto/Pix, a Asaas confirma e a baixa é automática">Boleto Asaas · baixa automática</span>
                                    )}
                                    {p.boletoUrl && <a href={p.boletoUrl} target="_blank" rel="noopener noreferrer" className="text-[9px] font-bold text-sky-400 underline">ver boleto</a>}
                                    {p.pago && p.pagoEm && (
                                      p.tipo === 'lancamento' && editandoDataPagoId === p.lanc!.id ? (
                                        <span className="flex items-center gap-1">
                                          <input type="date" autoFocus value={dataPagamentoPorLinha[p.lanc!.id] ?? p.pagoEm} onChange={e => setDataPagamentoPorLinha(prev => ({ ...prev, [p.lanc!.id]: e.target.value }))} className="bg-white/5 border border-white/10 rounded-lg px-1.5 py-0.5 text-white text-[9px] font-bold outline-none" />
                                          <button onClick={() => corrigirDataPagamento(p.lanc!.id, dataPagamentoPorLinha[p.lanc!.id] ?? p.pagoEm!, 'entrada')} disabled={ocupado} className="text-[var(--cor-primaria)] hover:brightness-110"><CheckCircle2 size={12}/></button>
                                          <button onClick={() => setEditandoDataPagoId(null)} className="text-slate-500 hover:text-white"><X size={12}/></button>
                                        </span>
                                      ) : (
                                        <button disabled={p.tipo !== 'lancamento'} onClick={() => p.tipo === 'lancamento' && setEditandoDataPagoId(p.lanc!.id)} title={p.tipo === 'lancamento' ? 'Corrigir data de recebimento' : undefined} className="text-[9px] font-black bg-[rgb(var(--cor-primaria-rgb)/10%)] text-[var(--cor-primaria)] border border-[rgb(var(--cor-primaria-rgb)/30%)] px-2 py-0.5 rounded enabled:hover:brightness-110">
                                          Recebido em {new Date(p.pagoEm + 'T00:00:00').toLocaleDateString('pt-BR')}{p.pagoPelaAsaas ? ' · Asaas' : p.vendaInteira ? ' · baixa da venda inteira' : ''}
                                        </button>
                                      )
                                    )}
                                  </div>
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                  <span className={`text-[9px] font-black uppercase px-2 py-1 rounded-full ${st.cls}`}>{st.label}</span>
                                  <span className="font-black text-white text-sm w-24 text-right">R$ {p.valor.toLocaleString('pt-BR', { minimumFractionDigits: 0 })}</span>
                                  {p.pago ? (
                                    p.pagoPelaAsaas ? (
                                      <span className="text-[9px] font-black text-slate-500 uppercase px-3 py-1.5 w-[84px] text-center">Automático</span>
                                    ) : (
                                      <button
                                        onClick={() => p.tipo === 'lancamento' || p.vendaInteira ? estornarEntradaPaga(p.lanc!.id) : marcarParcelaPlano(g, p, null)}
                                        disabled={ocupado}
                                        title={p.vendaInteira ? 'Desfaz a baixa da venda inteira' : undefined}
                                        className="bg-white/5 hover:bg-white/10 text-slate-400 px-3 py-1.5 rounded-xl text-[9px] font-black uppercase flex items-center gap-1">
                                        {ocupado ? <Loader2 size={10} className="animate-spin"/> : <X size={10}/>} Estornar
                                      </button>
                                    )
                                  ) : (
                                    <>
                                      <input type="date" value={dataPagamentoPorLinha[chaveData] ?? hoje} onChange={e => setDataPagamentoPorLinha(prev => ({ ...prev, [chaveData]: e.target.value }))} className="bg-white/5 border border-white/10 rounded-lg px-2 py-1.5 text-white text-[10px] font-bold outline-none" />
                                      <button
                                        onClick={() => { const dt = dataPagamentoPorLinha[chaveData] ?? hoje; if (p.tipo === 'lancamento') marcarEntradaPaga(p.lanc!.id, dt); else marcarParcelaPlano(g, p, dt); }}
                                        disabled={ocupado}
                                        title={p.origem === 'asaas' ? 'Cliente pagou fora do boleto (Pix direto, dinheiro…). Cancele o boleto na Asaas pra ele não pagar duas vezes.' : undefined}
                                        className="bg-[rgb(var(--cor-primaria-rgb)/10%)] hover:bg-[rgb(var(--cor-primaria-rgb)/20%)] border border-[rgb(var(--cor-primaria-rgb)/30%)] text-[var(--cor-primaria)] px-3 py-1.5 rounded-xl text-[9px] font-black uppercase flex items-center gap-1">
                                        {ocupado ? <Loader2 size={10} className="animate-spin"/> : <CheckCircle2 size={10}/>} {p.origem === 'asaas' ? 'Recebido por fora' : 'Marcar Recebida'}
                                      </button>
                                    </>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                          <div className="py-2 pr-4 pl-10 flex justify-end">
                            <button onClick={() => abrirDetalhePagamento(g.lancPrincipal)} className="text-[9px] font-black uppercase text-slate-500 hover:text-white">Ver boletos e detalhes da venda</button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
                {entradasDoMes.map(d => (
                  <div key={d.id} className="flex flex-col md:flex-row md:items-center justify-between gap-3 p-4 hover:bg-white/[0.02] transition-colors">
                    <div className="min-w-0">
                      <p className="font-black text-white uppercase truncate hover:underline cursor-pointer inline-block max-w-full align-top" onClick={() => abrirDetalhePagamento(d)} title="Ver detalhe de pagamento">{d.titulo}</p>
                      <div className="flex items-center gap-2 mt-1 flex-wrap">
                        {d.unidade && <span className="text-[9px] text-slate-500">{d.unidade}</span>}
                        <span className="text-[9px] text-slate-600">Vence: {new Date(d.data_vencimento + 'T00:00:00').toLocaleDateString('pt-BR')}</span>
                        {d.nf_numero && <span title={d.nf_chave_acesso || ''} className="text-[9px] font-black bg-purple-500/10 text-purple-400 px-2 py-0.5 rounded uppercase">NF {d.nf_numero}</span>}
                        {d.data_pagamento && (
                          editandoDataPagoId === d.id ? (
                            <span className="flex items-center gap-1">
                              <input type="date" autoFocus value={dataPagamentoPorLinha[d.id] ?? d.data_pagamento} onChange={e => setDataPagamentoPorLinha(prev => ({ ...prev, [d.id]: e.target.value }))} className="bg-white/5 border border-white/10 rounded-lg px-1.5 py-0.5 text-white text-[9px] font-bold outline-none" />
                              <button onClick={() => corrigirDataPagamento(d.id, dataPagamentoPorLinha[d.id] ?? d.data_pagamento!, 'entrada')} disabled={salvando === String(d.id)} className="text-[var(--cor-primaria)] hover:brightness-110"><CheckCircle2 size={12}/></button>
                              <button onClick={() => setEditandoDataPagoId(null)} className="text-slate-500 hover:text-white"><X size={12}/></button>
                            </span>
                          ) : (
                            <button onClick={() => setEditandoDataPagoId(d.id)} title="Corrigir data de recebimento" className="text-[9px] font-black bg-[rgb(var(--cor-primaria-rgb)/10%)] text-[var(--cor-primaria)] border border-[rgb(var(--cor-primaria-rgb)/30%)] px-2 py-0.5 rounded hover:brightness-110">
                              Recebido em {new Date(d.data_pagamento + 'T00:00:00').toLocaleDateString('pt-BR')}
                            </button>
                          )
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      {(() => { const st = statusLancamentoInfo(d); return <span className={`text-[9px] font-black uppercase px-2 py-1 rounded-full ${st.cls}`}>{st.label}</span>; })()}
                      <span className="font-black text-white">R$ {(d.valor || 0).toLocaleString('pt-BR', { minimumFractionDigits: 0 })}</span>
                      {d.status === 'pago' ? (
                        <button onClick={() => estornarEntradaPaga(d.id)} disabled={salvando === String(d.id)} className="bg-white/5 hover:bg-white/10 text-slate-400 px-3 py-1.5 rounded-xl text-[9px] font-black uppercase flex items-center gap-1">
                          {salvando === String(d.id) ? <Loader2 size={10} className="animate-spin"/> : <X size={10}/>} Estornar
                        </button>
                      ) : (
                        <>
                          <input type="date" value={dataPagamentoPorLinha[d.id] ?? hoje} onChange={e => setDataPagamentoPorLinha(prev => ({ ...prev, [d.id]: e.target.value }))} className="bg-white/5 border border-white/10 rounded-lg px-2 py-1.5 text-white text-[10px] font-bold outline-none" />
                          <button onClick={() => marcarEntradaPaga(d.id, dataPagamentoPorLinha[d.id] ?? hoje)} disabled={salvando === String(d.id)} className="bg-[rgb(var(--cor-primaria-rgb)/10%)] hover:bg-[rgb(var(--cor-primaria-rgb)/20%)] border border-[rgb(var(--cor-primaria-rgb)/30%)] text-[var(--cor-primaria)] px-3 py-1.5 rounded-xl text-[9px] font-black uppercase flex items-center gap-1">
                            {salvando === String(d.id) ? <Loader2 size={10} className="animate-spin"/> : <CheckCircle2 size={10}/>} Marcar Recebida
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      ) : (
        <>
          <div className="flex items-center justify-between gap-3 mb-6">
            <h3 className="font-black uppercase text-sm text-slate-300">Resultado do ano</h3>
            <div className="flex items-center gap-2">
              <button onClick={() => setAnoDRE(a => a - 1)} className="w-8 h-8 rounded-lg bg-white/5 hover:bg-white/10 text-slate-400 flex items-center justify-center font-black">‹</button>
              <span className="text-white font-black text-sm w-14 text-center">{anoDRE}</span>
              <button onClick={() => setAnoDRE(a => a + 1)} className="w-8 h-8 rounded-lg bg-white/5 hover:bg-white/10 text-slate-400 flex items-center justify-center font-black">›</button>
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-2 md:gap-4 mb-6 max-md:[&_h2]:text-lg max-md:[&>*]:p-3.5">
            <div className="bg-[rgb(var(--cor-primaria-rgb)/5%)] border border-[rgb(var(--cor-primaria-rgb)/20%)] p-5 rounded-2xl">
              <p className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Receita</p>
              <h2 className="text-2xl font-black text-[var(--cor-primaria)] mt-1">R$ {dreAno.receita.toLocaleString('pt-BR', { minimumFractionDigits: 0 })}</h2>
            </div>
            <div className="bg-red-500/5 border border-red-500/20 p-5 rounded-2xl">
              <p className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Despesa</p>
              <h2 className="text-2xl font-black text-red-400 mt-1">R$ {dreAno.despesa.toLocaleString('pt-BR', { minimumFractionDigits: 0 })}</h2>
            </div>
            <div className={`${dreAno.resultado >= 0 ? 'bg-[rgb(var(--cor-primaria-rgb)/5%)] border-[rgb(var(--cor-primaria-rgb)/20%)]' : 'bg-red-500/5 border-red-500/20'} border p-5 rounded-2xl`}>
              <p className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Resultado</p>
              <h2 className={`text-2xl font-black mt-1 ${dreAno.resultado >= 0 ? 'text-[var(--cor-primaria)]' : 'text-red-400'}`}>R$ {dreAno.resultado.toLocaleString('pt-BR', { minimumFractionDigits: 0 })}</h2>
            </div>
            <div className="bg-[#0F172A] border border-white/10 p-5 rounded-2xl">
              <p className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Margem</p>
              <h2 className="text-2xl font-black text-white mt-1">{dreAno.margem.toFixed(0)}%</h2>
            </div>
          </div>

          <div className="bg-[#0F172A] border border-white/10 rounded-3xl p-6 mb-6">
            <h3 className="font-black uppercase text-sm text-slate-300 mb-5">Receita × Despesa por mês</h3>
            <div className="flex items-end gap-2 h-40 border-b border-white/5 pt-5">
              {dreMensal.map(m => {
                const maxVal = Math.max(...dreMensal.map(x => Math.max(x.receita, x.despesa)), 1);
                return (
                  <div key={m.label} className="flex-1 flex flex-col items-center justify-end h-full gap-0.5">
                    <div className="w-full flex items-end justify-center gap-0.5 h-full">
                      <div className="flex-1 relative bg-[var(--cor-primaria)] rounded-t-sm" style={{ height: `${Math.max((m.receita / maxVal) * 100, m.receita > 0 ? 3 : 0)}%` }} title={`Receita: R$ ${m.receita.toLocaleString('pt-BR')}`}>
                        {m.receita > 0 && (
                          <span className="absolute -top-4 left-1/2 -translate-x-1/2 text-[8px] font-black text-slate-400 whitespace-nowrap">{formatCompacto(m.receita)}</span>
                        )}
                      </div>
                      <div className="flex-1 relative bg-red-500/70 rounded-t-sm" style={{ height: `${Math.max((m.despesa / maxVal) * 100, m.despesa > 0 ? 3 : 0)}%` }} title={`Despesa: R$ ${m.despesa.toLocaleString('pt-BR')}`}>
                        {m.despesa > 0 && (
                          <span className="absolute -top-4 left-1/2 -translate-x-1/2 text-[8px] font-black text-slate-400 whitespace-nowrap">{formatCompacto(m.despesa)}</span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="flex gap-2 mt-1.5">
              {dreMensal.map(m => (
                <span key={m.label} className="flex-1 text-center text-[9px] font-black text-slate-500 uppercase">{m.label}</span>
              ))}
            </div>
            <div className="flex items-center gap-4 mt-4">
              <span className="flex items-center gap-1.5 text-[10px] font-bold text-slate-400"><span className="w-2.5 h-2.5 rounded-sm bg-[var(--cor-primaria)] inline-block"/> Receita</span>
              <span className="flex items-center gap-1.5 text-[10px] font-bold text-slate-400"><span className="w-2.5 h-2.5 rounded-sm bg-red-500/70 inline-block"/> Despesa</span>
            </div>
          </div>

          <div className="bg-[#0F172A] border border-white/10 rounded-3xl overflow-hidden">
            <div className="p-5 border-b border-white/5">
              <h3 className="font-black uppercase text-sm text-slate-300">Fluxo de Caixa Projetado</h3>
              <p className="text-slate-500 text-[10px] font-bold uppercase tracking-widest mt-0.5">Próximos 6 meses · entradas/despesas pendentes + recorrências</p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-white/5">
                    <th className="text-left p-3 text-slate-500 font-black uppercase text-[9px]">Mês</th>
                    <th className="text-right p-3 text-slate-500 font-black uppercase text-[9px]">Entradas</th>
                    <th className="text-right p-3 text-slate-500 font-black uppercase text-[9px]">Saídas</th>
                    <th className="text-right p-3 text-slate-500 font-black uppercase text-[9px]">Saldo do Mês</th>
                    <th className="text-right p-3 text-slate-500 font-black uppercase text-[9px]">Acumulado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {fluxoProjetado.map(m => (
                    <tr key={m.chave}>
                      <td className="p-3 font-black text-white uppercase">{m.label}</td>
                      <td className="p-3 text-right text-[var(--cor-primaria)] font-bold">R$ {m.entradas.toLocaleString('pt-BR', { minimumFractionDigits: 0 })}</td>
                      <td className="p-3 text-right text-red-400 font-bold">R$ {m.saidas.toLocaleString('pt-BR', { minimumFractionDigits: 0 })}</td>
                      <td className={`p-3 text-right font-black ${m.saldo >= 0 ? 'text-white' : 'text-red-400'}`}>R$ {m.saldo.toLocaleString('pt-BR', { minimumFractionDigits: 0 })}</td>
                      <td className={`p-3 text-right font-black ${m.acumulado >= 0 ? 'text-[var(--cor-primaria)]' : 'text-red-400'}`}>R$ {m.acumulado.toLocaleString('pt-BR', { minimumFractionDigits: 0 })}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
      {/* Modal de Cobrança Asaas */}
      {cobrancaLead && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4" onClick={() => setCobrancaLead(null)}>
          <div className="bg-[#0F172A] border border-white/10 rounded-3xl p-6 w-full max-w-md shadow-2xl" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-5">
              <div>
                <h3 className="font-black text-white uppercase italic text-lg">Gerar Cobrança</h3>
                <p className="text-slate-500 text-xs font-bold truncate">{cobrancaLead.empresa}</p>
              </div>
              <button onClick={() => setCobrancaLead(null)} className="text-slate-500 hover:text-white p-1"><X size={18}/></button>
            </div>

            {!cobrancaResultado ? (
              <div className="space-y-4">
                <div className="bg-black/30 border border-white/5 rounded-2xl p-4 flex items-center justify-between">
                  <span className="text-slate-400 text-xs font-bold uppercase">Valor</span>
                  <span className="text-white font-black text-lg">R$ {(cobrancaLead.valor_total || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
                </div>

                <div>
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1 block">Tipo de cobrança</label>
                  <div className="grid grid-cols-2 gap-2">
                    {(['PIX', 'BOLETO'] as const).map(t => (
                      <button key={t} onClick={() => setCobrancaTipo(t)} className={`py-3 rounded-xl text-xs font-black uppercase tracking-widest transition-all flex items-center justify-center gap-2 ${cobrancaTipo === t ? 'bg-[var(--cor-primaria)] text-[#0B1120]' : 'bg-white/5 text-slate-400 hover:bg-white/10'}`}>
                        {t === 'PIX' ? <QrCode size={14}/> : <Barcode size={14}/>} {t}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1 block">CPF / CNPJ do cliente</label>
                  <input
                    type="text"
                    value={cobrancaCpfCnpj}
                    onChange={e => setCobrancaCpfCnpj(e.target.value)}
                    placeholder="00.000.000/0001-00"
                    className="w-full bg-black/40 border border-white/10 rounded-xl py-3 px-4 text-white text-sm outline-none focus:border-[var(--cor-primaria)] transition-all"
                  />
                </div>

                <div>
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1 block">Vencimento</label>
                  <input
                    type="date"
                    value={cobrancaVencimento}
                    onChange={e => setCobrancaVencimento(e.target.value)}
                    className="w-full bg-black/40 border border-white/10 rounded-xl py-3 px-4 text-white text-sm outline-none focus:border-[var(--cor-primaria)] transition-all"
                  />
                </div>

                <div>
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1 block">E-mail (opcional)</label>
                  <input
                    type="email"
                    value={cobrancaEmail}
                    onChange={e => setCobrancaEmail(e.target.value)}
                    placeholder="cliente@email.com"
                    className="w-full bg-black/40 border border-white/10 rounded-xl py-3 px-4 text-white text-sm outline-none focus:border-[var(--cor-primaria)] transition-all"
                  />
                </div>

                {cobrancaErro && (
                  <div className="bg-red-500/10 border border-red-500/20 text-red-400 text-xs font-bold p-3 rounded-xl">{cobrancaErro}</div>
                )}

                <button
                  onClick={gerarCobranca}
                  disabled={cobrancaLoading || !cobrancaCpfCnpj || !cobrancaVencimento}
                  className="w-full bg-[var(--cor-primaria)] hover:bg-[#16A34A] text-[#0B1120] font-black uppercase text-xs tracking-widest py-4 rounded-xl transition-all flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {cobrancaLoading ? <Loader2 size={16} className="animate-spin"/> : <Zap size={16}/>}
                  {cobrancaLoading ? 'Gerando...' : `Gerar ${cobrancaTipo}`}
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="bg-[rgb(var(--cor-primaria-rgb)/10%)] border border-[rgb(var(--cor-primaria-rgb)/30%)] rounded-2xl p-4 text-center">
                  <CheckCircle2 size={32} className="text-[var(--cor-primaria)] mx-auto mb-2"/>
                  <p className="text-white font-black text-sm uppercase">Cobrança gerada com sucesso!</p>
                  <p className="text-slate-400 text-xs mt-1">R$ {Number(cobrancaResultado.valor).toLocaleString('pt-BR', { minimumFractionDigits: 2 })} · Vence {new Date(cobrancaResultado.vencimento + 'T12:00:00').toLocaleDateString('pt-BR')}</p>
                </div>

                {cobrancaResultado.tipo === 'PIX' && cobrancaResultado.pixPayload && (
                  <div className="space-y-3">
                    {cobrancaResultado.pixQrcode && (
                      <div className="flex justify-center">
                        <img src={`data:image/png;base64,${cobrancaResultado.pixQrcode}`} alt="QR Code PIX" className="w-48 h-48 rounded-xl border border-white/10"/>
                      </div>
                    )}
                    <div className="bg-black/30 border border-white/10 rounded-xl p-3">
                      <p className="text-[9px] font-black text-slate-500 uppercase mb-1">Copia e cola PIX</p>
                      <p className="text-white text-xs font-mono break-all leading-relaxed">{cobrancaResultado.pixPayload}</p>
                    </div>
                    <button onClick={() => copiar(cobrancaResultado.pixPayload)} className="w-full bg-white/5 hover:bg-white/10 text-white font-black uppercase text-xs py-3 rounded-xl flex items-center justify-center gap-2 transition-all">
                      <Copy size={14}/> {copiado ? 'Copiado!' : 'Copiar código PIX'}
                    </button>
                  </div>
                )}

                {cobrancaResultado.tipo === 'BOLETO' && (
                  <div className="space-y-3">
                    {cobrancaResultado.linhaDigitavel && (
                      <div className="bg-black/30 border border-white/10 rounded-xl p-3">
                        <p className="text-[9px] font-black text-slate-500 uppercase mb-1">Linha Digitável</p>
                        <p className="text-white text-xs font-mono break-all">{cobrancaResultado.linhaDigitavel}</p>
                      </div>
                    )}
                    <div className="flex gap-2">
                      {cobrancaResultado.linhaDigitavel && (
                        <button onClick={() => copiar(cobrancaResultado.linhaDigitavel)} className="flex-1 bg-white/5 hover:bg-white/10 text-white font-black uppercase text-xs py-3 rounded-xl flex items-center justify-center gap-2 transition-all">
                          <Copy size={14}/> {copiado ? 'Copiado!' : 'Copiar código'}
                        </button>
                      )}
                      {cobrancaResultado.bankSlipUrl && (
                        <a href={cobrancaResultado.bankSlipUrl} target="_blank" rel="noopener noreferrer" className="flex-1 bg-blue-500/10 hover:bg-blue-500/20 border border-blue-500/30 text-blue-400 font-black uppercase text-xs py-3 rounded-xl flex items-center justify-center gap-2 transition-all">
                          <ExternalLink size={14}/> Ver boleto
                        </a>
                      )}
                    </div>
                  </div>
                )}

                {cobrancaResultado.invoiceUrl && (
                  <a href={cobrancaResultado.invoiceUrl} target="_blank" rel="noopener noreferrer" className="w-full bg-white/5 hover:bg-white/10 text-slate-300 font-black uppercase text-xs py-3 rounded-xl flex items-center justify-center gap-2 transition-all">
                    <ExternalLink size={14}/> Abrir fatura online
                  </a>
                )}

                <p className="text-center text-[10px] text-slate-600">Quando o cliente pagar, o sistema atualiza automaticamente via webhook.</p>

                <button
                  onClick={() => { if (cobrancaLead) abrirNfse(cobrancaLead, cobrancaResultado.paymentId); setCobrancaLead(null); }}
                  className="w-full bg-purple-500/10 hover:bg-purple-500/20 border border-purple-500/30 text-purple-400 font-black uppercase text-xs py-3 rounded-xl flex items-center justify-center gap-2 transition-all"
                >
                  <FileText size={14}/> Emitir NFS-e desta cobrança
                </button>

                <button onClick={() => { setCobrancaResultado(null); }} className="w-full text-slate-500 hover:text-white text-xs font-bold uppercase py-2 transition-colors">
                  Gerar outra cobrança
                </button>
              </div>
            )}
          </div>
        </div>
      )}
      {/* Modal de Emissão de NFS-e */}
      {nfseLead && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4" onClick={() => setNfseLead(null)}>
          <div className="bg-[#0F172A] border border-white/10 rounded-3xl p-6 w-full max-w-md shadow-2xl" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-5">
              <div>
                <h3 className="font-black text-white uppercase italic text-lg">Emitir NFS-e</h3>
                <p className="text-slate-500 text-xs font-bold truncate">{nfseLead.empresa}</p>
              </div>
              <button onClick={() => setNfseLead(null)} className="text-slate-500 hover:text-white p-1"><X size={18}/></button>
            </div>

            {!nfseResultado ? (
              <div className="space-y-4">
                <div className="bg-black/30 border border-white/5 rounded-2xl p-4 flex items-center justify-between">
                  <span className="text-slate-400 text-xs font-bold uppercase">Valor</span>
                  <span className="text-white font-black text-lg">R$ {(nfseLead.valor_total || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
                </div>

                <div>
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1 block">CPF / CNPJ do cliente</label>
                  <input
                    type="text"
                    value={nfseCpfCnpj}
                    onChange={e => setNfseCpfCnpj(e.target.value)}
                    placeholder="00.000.000/0001-00"
                    className="w-full bg-black/40 border border-white/10 rounded-xl py-3 px-4 text-white text-sm outline-none focus:border-[var(--cor-primaria)] transition-all"
                  />
                </div>

                {nfseErro && (
                  <div className="bg-red-500/10 border border-red-500/20 text-red-400 text-xs font-bold p-3 rounded-xl">{nfseErro}</div>
                )}

                <p className="text-center text-[10px] text-slate-600">Usa o código de serviço e as alíquotas configurados em Configurações → Emissão de Nota Fiscal.</p>

                <button
                  onClick={emitirNfse}
                  disabled={nfseLoading || !nfseCpfCnpj}
                  className="w-full bg-purple-500 hover:bg-purple-600 text-white font-black uppercase text-xs tracking-widest py-4 rounded-xl transition-all flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {nfseLoading ? <Loader2 size={16} className="animate-spin"/> : <FileText size={16}/>}
                  {nfseLoading ? 'Emitindo...' : 'Emitir NFS-e'}
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="bg-[rgb(var(--cor-primaria-rgb)/10%)] border border-[rgb(var(--cor-primaria-rgb)/30%)] rounded-2xl p-4 text-center">
                  <CheckCircle2 size={32} className="text-[var(--cor-primaria)] mx-auto mb-2"/>
                  <p className="text-white font-black text-sm uppercase">Nota fiscal emitida!</p>
                  <p className="text-slate-400 text-xs mt-1">{nfseResultado.statusDescription || nfseResultado.status}</p>
                </div>

                {nfseResultado.pdfUrl && (
                  <a href={nfseResultado.pdfUrl} target="_blank" rel="noopener noreferrer" className="w-full bg-white/5 hover:bg-white/10 text-slate-300 font-black uppercase text-xs py-3 rounded-xl flex items-center justify-center gap-2 transition-all">
                    <ExternalLink size={14}/> Ver PDF da nota
                  </a>
                )}

                <button onClick={() => { setNfseResultado(null); }} className="w-full text-slate-500 hover:text-white text-xs font-bold uppercase py-2 transition-colors">
                  Emitir outra nota
                </button>
              </div>
            )}
          </div>
        </div>
      )}
      {/* Modal de Detalhe de Pagamento — clicar num lançamento de Contas a Receber */}
      {detalhePagamento && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4" onClick={() => setDetalhePagamento(null)}>
          <div className="bg-[#0F172A] border border-white/10 rounded-3xl w-full max-w-lg shadow-2xl max-h-[85vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
            <div className="p-6 border-b border-white/5 flex items-center justify-between sticky top-0 bg-[#0F172A] z-10">
              <div className="min-w-0">
                <h3 className="font-black text-white uppercase italic text-lg truncate">{detalhePagamento.titulo}</h3>
                {detalheLeadPagamento?.telefone && <p className="text-slate-500 text-xs">{detalheLeadPagamento.telefone}</p>}
              </div>
              <button onClick={() => setDetalhePagamento(null)} className="text-slate-500 hover:text-white p-1 shrink-0"><X size={18}/></button>
            </div>

            <div className="p-6 space-y-4">
              {carregandoDetalhePagamento ? (
                <div className="p-10 text-center"><Loader2 className="animate-spin text-slate-600 mx-auto" size={28}/></div>
              ) : (
                <>
                  {(() => {
                    const cobrancas = Array.isArray(detalheLeadPagamento?.cobrancas_manuais) ? detalheLeadPagamento.cobrancas_manuais : [];
                    const carne = Array.isArray(detalheLeadPagamento?.parcelas_detalhe) ? detalheLeadPagamento.parcelas_detalhe : [];

                    if (cobrancas.length > 0) {
                      return (
                        <div>
                          <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-2">Parcelas / boletos gerados</p>
                          <div className="space-y-1.5">
                            {[...cobrancas].reverse().map((c: any, i: number) => {
                              const st = statusCobrancaInfo(c);
                              return (
                                <div key={i} className="bg-black/30 border border-white/10 rounded-xl p-3 flex items-center justify-between gap-2">
                                  <div className="min-w-0">
                                    <p className="text-white text-xs font-bold truncate">{c.tipo}{c.parcela ? ` · parcela ${c.parcela}` : ''} · R$ {Number(c.valor).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</p>
                                    <p className="text-slate-500 text-[10px]">{c.pago ? `Pago em ${new Date(c.dataPagamento + 'T00:00:00').toLocaleDateString('pt-BR')}` : `Vence ${c.vencimento ? new Date(c.vencimento + 'T00:00:00').toLocaleDateString('pt-BR') : '—'}`}</p>
                                  </div>
                                  <span className={`shrink-0 text-[9px] font-black uppercase px-2 py-1 rounded-full ${st.cls}`}>{st.label}</span>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    }
                    if (carne.length > 0) {
                      return (
                        <div>
                          <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-2">Carnê combinado (sem boleto gerado ainda)</p>
                          <div className="space-y-1.5">
                            {carne.map((p: any, i: number) => (
                              <div key={i} className="bg-black/30 border border-white/10 rounded-xl p-3 flex items-center justify-between gap-2">
                                <p className="text-white text-xs">Parcela {i + 1}/{carne.length} — {p.data ? new Date(p.data + 'T00:00:00').toLocaleDateString('pt-BR') : '—'}: <span className="font-bold">R$ {Number(p.valor).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span></p>
                                <span className="shrink-0 text-[9px] font-black uppercase px-2 py-1 rounded-full text-slate-500 bg-slate-500/10">Sem boleto</span>
                              </div>
                            ))}
                          </div>
                          <p className="text-slate-600 text-[9px] mt-2">Essas datas são o combinado com o cliente — só viram "pago/atrasado" de verdade quando um boleto/Pix é gerado pra elas em Pulse.</p>
                        </div>
                      );
                    }
                    // Sem lead vinculado (lançamento antigo/manual) ou lead sem carnê/cobranças —
                    // só o status único do lançamento em si.
                    const st = statusLancamentoInfo(detalhePagamento);
                    return (
                      <div className="bg-black/30 border border-white/10 rounded-xl p-4 flex items-center justify-between">
                        <div>
                          <p className="text-white text-sm font-bold">R$ {detalhePagamento.valor.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</p>
                          <p className="text-slate-500 text-xs">Vencimento {new Date(detalhePagamento.data_vencimento + 'T00:00:00').toLocaleDateString('pt-BR')}</p>
                        </div>
                        <span className={`text-[9px] font-black uppercase px-2 py-1 rounded-full ${st.cls}`}>{st.label}</span>
                      </div>
                    );
                  })()}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function FinancePage() {
  const auth = useAuth() || {};
  const empresa = auth.empresa;
  const isCDL = Boolean(empresa?.modulos?.cdl);
  return <FinanceiroPadrao isCDL={isCDL} />;
}
