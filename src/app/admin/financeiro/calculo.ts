// Cálculo do Financeiro da WeGrow — previsto × realizado por mês, metas e projeção.
// Fica separado da tela para a regra ser lida (e conferida) sem JSX no meio.

export type Lancamento = {
  id: number;
  tipo: 'entrada' | 'saida';
  categoria: string;
  descricao: string;
  valor: number;
  recorrente: boolean;
  data: string;               // competência (avulso) ou início (fixo), AAAA-MM-DD
  pago: boolean;              // só vale para avulso; fixo usa baixas por mês
  observacao: string | null;
  empresa_id: string | null;  // entrada de mensalidade recebida fora do Asaas
  dia_vencimento: number | null;
  encerrado_em: string | null;
};
export type Baixa = { id: number; lancamento_id: number; competencia: string; valor: number; pago_em: string };
export type Meta = { id: number; competencia: string; chave: string; valor: number };
export type Pagamento = {
  id: number; empresa_id: string | null; competencia: string | null; valor: number; valor_liquido: number | null;
  vencimento: string | null; pago_em: string | null; status: string | null; invoice_url: string | null;
};
export type Cliente = {
  empresa_id: string; nome: string; estagio: 'cliente' | 'teste' | 'demo' | 'suspensa';
  valor_mensal: number; dia_vencimento: number | null; asaas: boolean;
};

export type Status = 'pago' | 'parcial' | 'aberto' | 'vencido' | 'provisao';
export type ItemReceber = {
  chave: string; tipo: 'cliente' | 'fixo' | 'avulso';
  descricao: string; detalhe: string; categoria: string;
  previsto: number; realizado: number; vencimento: string | null; status: Status;
  origem?: 'asaas' | 'manual'; empresa_id?: string; lancamento?: Lancamento; baixa?: Baixa; faturas?: Pagamento[]; manuais?: Lancamento[];
};
export type ItemPagar = {
  chave: string; tipo: 'fixo' | 'avulso' | 'imposto';
  descricao: string; categoria: string;
  previsto: number; realizado: number; vencimento: string | null; status: Status;
  lancamento?: Lancamento; baixa?: Baixa;
};

export const ALIQUOTA_IMPOSTO = 0.06;
export const RECEBIDO_ASAAS = new Set(['RECEIVED', 'CONFIRMED', 'RECEIVED_IN_CASH']);
export const CAT_MENSALIDADE = 'mensalidade';

export const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export const MESES_CURTO = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

export const compDe = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
export const somaMes = (comp: string, n: number) => {
  const [a, m] = comp.split('-').map(Number);
  return compDe(new Date(a, m - 1 + n, 1));
};
export const rotuloMes = (comp: string, curto = false) => {
  const [a, m] = comp.split('-').map(Number);
  return curto ? `${MESES_CURTO[m - 1]}/${String(a).slice(2)}` : `${MESES[m - 1]} ${a}`;
};
export const hojeISO = () => {
  const d = new Date();
  return `${compDe(d)}-${String(d.getDate()).padStart(2, '0')}`;
};
/** Data com o dia de vencimento dentro da competência (31 em fevereiro vira o último dia). */
export const dataNoMes = (comp: string, dia: number) => {
  const [a, m] = comp.split('-').map(Number);
  const ultimo = new Date(a, m, 0).getDate();
  return `${comp}-${String(Math.min(dia, ultimo)).padStart(2, '0')}`;
};

const fixoAtivo = (l: Lancamento, comp: string) =>
  l.recorrente && l.data.slice(0, 7) <= comp && (!l.encerrado_em || l.encerrado_em.slice(0, 7) > comp);

const statusDe = (previsto: number, realizado: number, vencimento: string | null, hoje: string): Status => {
  if (previsto > 0 && realizado >= previsto - 0.5) return 'pago';
  if (previsto === 0 && realizado > 0) return 'pago';
  if (vencimento && vencimento < hoje) return 'vencido';
  if (realizado > 0) return 'parcial';
  return 'aberto';
};

/** Meta vigente: a gravada na competência mais recente que não passa do mês pedido. */
export function metaVigente(metas: Meta[], chave: string, comp: string): number | null {
  let achou: Meta | null = null;
  for (const m of metas) if (m.chave === chave && m.competencia <= comp && (!achou || m.competencia > achou.competencia)) achou = m;
  return achou ? Number(achou.valor) : null;
}

export type Base = { lancamentos: Lancamento[]; baixas: Baixa[]; pagamentos: Pagamento[]; clientes: Cliente[] };

export function calcularMes(b: Base, comp: string) {
  const hoje = hojeISO();
  const ordem: Record<Status, number> = { vencido: 0, aberto: 1, parcial: 2, provisao: 3, pago: 4 };
  const porVenc = <T extends { status: Status; vencimento: string | null; previsto: number }>(a: T, c: T) =>
    ordem[a.status] - ordem[c.status] || (a.vencimento || '9').localeCompare(c.vencimento || '9') || c.previsto - a.previsto;
  const baixaDe = (id: number) => b.baixas.find(x => x.lancamento_id === id && x.competencia === comp);

  // ── A receber ──────────────────────────────────────────────────────────
  const receber: ItemReceber[] = [];
  for (const c of b.clientes) {
    const faturas = b.pagamentos.filter(p => p.empresa_id === c.empresa_id && p.competencia === comp);
    const manuais = b.lancamentos.filter(l => l.tipo === 'entrada' && l.empresa_id === c.empresa_id && !l.recorrente && l.data.slice(0, 7) === comp);
    // Só entra quem é cliente fechado, ou quem (mesmo em teste) já tem cobrança/recebimento no mês.
    if (c.estagio !== 'cliente' && faturas.length === 0 && manuais.length === 0) continue;
    if (c.estagio === 'demo') continue;
    const previsto = faturas.length ? faturas.reduce((s, p) => s + Number(p.valor), 0) : c.valor_mensal;
    const realizado =
      faturas.filter(p => RECEBIDO_ASAAS.has(p.status || '')).reduce((s, p) => s + Number(p.valor), 0) +
      manuais.filter(l => l.pago).reduce((s, l) => s + Number(l.valor), 0);
    const vencs = faturas.map(p => p.vencimento).filter(Boolean).sort() as string[];
    const vencimento = vencs[0]?.slice(0, 10) || (c.dia_vencimento ? dataNoMes(comp, c.dia_vencimento) : null);
    let status = statusDe(previsto, realizado, vencimento, hoje);
    if (status !== 'pago' && faturas.some(p => p.status === 'OVERDUE')) status = 'vencido';
    receber.push({
      chave: `cli-${c.empresa_id}`, tipo: 'cliente', descricao: c.nome,
      detalhe: faturas.length ? `Asaas${faturas.length > 1 ? ` · ${faturas.length} cobranças` : ''}` : (c.asaas ? 'Asaas · sem cobrança no mês' : 'Fora do Asaas'),
      categoria: CAT_MENSALIDADE, previsto, realizado, vencimento, status,
      origem: faturas.length ? 'asaas' : 'manual', empresa_id: c.empresa_id, faturas, manuais,
    });
  }
  for (const l of b.lancamentos) {
    if (l.tipo !== 'entrada' || l.empresa_id) continue;
    if (fixoAtivo(l, comp)) {
      const baixa = baixaDe(l.id);
      const venc = l.dia_vencimento ? dataNoMes(comp, l.dia_vencimento) : null;
      receber.push({ chave: `fix-${l.id}`, tipo: 'fixo', descricao: l.descricao, detalhe: 'Todo mês', categoria: l.categoria,
        previsto: Number(l.valor), realizado: baixa ? Number(baixa.valor) : 0, vencimento: venc,
        status: baixa ? 'pago' : statusDe(Number(l.valor), 0, venc, hoje), lancamento: l, baixa });
    } else if (!l.recorrente && l.data.slice(0, 7) === comp) {
      receber.push({ chave: `av-${l.id}`, tipo: 'avulso', descricao: l.descricao, detalhe: 'Avulso', categoria: l.categoria,
        previsto: Number(l.valor), realizado: l.pago ? Number(l.valor) : 0, vencimento: l.data,
        status: l.pago ? 'pago' : statusDe(Number(l.valor), 0, l.data, hoje), lancamento: l });
    }
  }
  receber.sort(porVenc);

  // ── A pagar ────────────────────────────────────────────────────────────
  const pagar: ItemPagar[] = [];
  for (const l of b.lancamentos) {
    if (l.tipo !== 'saida') continue;
    if (fixoAtivo(l, comp)) {
      const baixa = baixaDe(l.id);
      const venc = l.dia_vencimento ? dataNoMes(comp, l.dia_vencimento) : null;
      pagar.push({ chave: `fix-${l.id}`, tipo: 'fixo', descricao: l.descricao, categoria: l.categoria,
        previsto: Number(l.valor), realizado: baixa ? Number(baixa.valor) : 0, vencimento: venc,
        status: baixa ? 'pago' : statusDe(Number(l.valor), 0, venc, hoje), lancamento: l, baixa });
    } else if (!l.recorrente && l.data.slice(0, 7) === comp) {
      pagar.push({ chave: `av-${l.id}`, tipo: 'avulso', descricao: l.descricao, categoria: l.categoria,
        previsto: Number(l.valor), realizado: l.pago ? Number(l.valor) : 0, vencimento: l.data,
        status: l.pago ? 'pago' : statusDe(Number(l.valor), 0, l.data, hoje), lancamento: l });
    }
  }

  const receitaPrevista = receber.reduce((s, i) => s + Math.max(i.previsto, i.realizado), 0);
  const receitaRecebida = receber.reduce((s, i) => s + i.realizado, 0);

  // Imposto: provisão de 6% da receita prevista, descontado o que já foi lançado como imposto no mês.
  const impostoEstimado = receitaPrevista * ALIQUOTA_IMPOSTO;
  const impostoLancado = pagar.filter(i => i.categoria === 'imposto').reduce((s, i) => s + i.previsto, 0);
  const provisaoImposto = Math.max(0, impostoEstimado - impostoLancado);
  if (provisaoImposto > 0.005) {
    pagar.push({ chave: 'imposto', tipo: 'imposto', descricao: `Imposto estimado (${Math.round(ALIQUOTA_IMPOSTO * 100)}% da receita)`,
      categoria: 'imposto', previsto: provisaoImposto, realizado: 0, vencimento: dataNoMes(somaMes(comp, 1), 20), status: 'provisao' });
  }
  pagar.sort(porVenc);

  const despesaPrevista = pagar.reduce((s, i) => s + Math.max(i.previsto, i.realizado), 0);
  const despesaPaga = pagar.reduce((s, i) => s + i.realizado, 0);

  const porCategoria: Record<string, { previsto: number; pago: number }> = {};
  for (const i of pagar) {
    const c = (porCategoria[i.categoria] ||= { previsto: 0, pago: 0 });
    c.previsto += Math.max(i.previsto, i.realizado); c.pago += i.realizado;
  }

  const mrr = b.clientes.filter(c => c.estagio === 'cliente').reduce((s, c) => s + c.valor_mensal, 0);

  return {
    receber, pagar, porCategoria, mrr,
    receitaPrevista, receitaRecebida, aReceber: Math.max(0, receitaPrevista - receitaRecebida),
    despesaPrevista, despesaPaga, aPagar: Math.max(0, despesaPrevista - despesaPaga),
    resultadoPrevisto: receitaPrevista - despesaPrevista,
    resultadoRealizado: receitaRecebida - despesaPaga,
    vencidosReceber: receber.filter(i => i.status === 'vencido').reduce((s, i) => s + i.previsto - i.realizado, 0),
    vencidosPagar: pagar.filter(i => i.status === 'vencido').reduce((s, i) => s + i.previsto - i.realizado, 0),
  };
}
export type ResumoMes = ReturnType<typeof calcularMes>;

/** Projeção dos próximos meses + distribuição de lucro (2/3 caixa, 1/3 sócios 60/40). */
export function projetar(b: Base, inicio: string, meses: number, saldoInicial: number) {
  let acumulado = saldoInicial;
  return Array.from({ length: meses }).map((_, i) => {
    const comp = somaMes(inicio, i);
    const r = calcularMes(b, comp);
    // No mês corrente o que já entrou/saiu já está no saldo informado: soma só o que falta.
    const entradas = r.receitaPrevista;
    const imposto = r.pagar.filter(p => p.categoria === 'imposto').reduce((s, p) => s + Math.max(p.previsto, p.realizado), 0);
    const saidas = r.despesaPrevista;
    const saldo = entradas - saidas;
    acumulado += i === 0 ? r.aReceber - r.aPagar : saldo;
    const distribuivel = Math.max(0, saldo);
    const socios = distribuivel / 3;
    return {
      comp, label: rotuloMes(comp, true), entradas, imposto, saidas: saidas - imposto, lucro: saldo,
      caixa: distribuivel * (2 / 3), willian: socios * 0.6, heitor: socios * 0.4, acumulado,
    };
  });
}
