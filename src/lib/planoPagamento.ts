// Plano de pagamento de uma venda, do jeito que o cliente vê no Portal do Cliente, a equipe
// marca na tela da venda e o Financeiro mostra em Contas a Receber (linha da venda que abre
// nas parcelas). Arquivo puro (sem servidor/navegador) — usado pelos três lados.
export type ParcelaPortal = {
  chave: string; rotulo: string; valor: number; vencimento: string | null;
  pago: boolean; pagoEm: string | null; boletoUrl: string | null; origem: 'asaas' | 'contrato';
  // Boleto/Pix Asaas ligado a esta parcela (baixa automática pelo webhook).
  asaasPaymentId?: string | null;
  // Pago pela confirmação da Asaas (não dá pra estornar por aqui) x marcado à mão pela equipe.
  pagoPelaAsaas?: boolean;
  pagoManual?: boolean;
};

function somarMeses(iso: string, n: number) {
  const [a, m, d] = iso.split('-').map(Number);
  const dt = new Date(a, m - 1 + n, 1);
  const ultimo = new Date(dt.getFullYear(), dt.getMonth() + 1, 0).getDate();
  dt.setDate(Math.min(d, ultimo));
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

type CobrancaAsaas = {
  asaasPaymentId?: string; tipo?: string; parcela?: number | string; valor?: number | string; vencimento?: string;
  pago?: boolean; dataPagamento?: string; invoiceUrl?: string; bankSlipUrl?: string; cancelada?: boolean;
};
export type LeadPagamento = {
  cobrancas_manuais?: CobrancaAsaas[] | null; parcelas_pagas?: Record<string, string> | null;
  valor_entrada?: number | string | null; valor_total?: number | string | null;
  parcelas_detalhe?: { data?: string; valor?: number | string }[] | null;
  parcelas?: string | null; vencimento?: string | null; vencimentos_datas?: string[] | null;
};

// Plano do contrato: entrada + carnê (parcelas_detalhe) ou N parcelas iguais do saldo.
function planoContrato(lead: LeadPagamento): Omit<ParcelaPortal, 'pago' | 'pagoEm' | 'boletoUrl' | 'origem'>[] {
  const itens: Omit<ParcelaPortal, 'pago' | 'pagoEm' | 'boletoUrl' | 'origem'>[] = [];
  const entrada = Number(lead.valor_entrada) || 0;
  if (entrada > 0) itens.push({ chave: 'entrada', rotulo: 'Entrada', valor: entrada, vencimento: null });

  const detalhe = Array.isArray(lead.parcelas_detalhe) ? lead.parcelas_detalhe : [];
  if (detalhe.length > 0) {
    detalhe.forEach((p, i) => itens.push({ chave: `p${i + 1}`, rotulo: `Parcela ${i + 1}/${detalhe.length}`, valor: Number(p.valor) || 0, vencimento: p.data || null }));
  } else {
    const qtd = Math.max(1, parseInt(lead.parcelas || '1', 10) || 1);
    const saldo = Math.max(0, (Number(lead.valor_total) || 0) - entrada);
    const datas: string[] = Array.isArray(lead.vencimentos_datas) && lead.vencimentos_datas.length === qtd
      ? lead.vencimentos_datas as string[]
      : lead.vencimento ? Array.from({ length: qtd }, (_, i) => somarMeses(lead.vencimento as string, i)) : [];
    if (saldo > 0) for (let i = 0; i < qtd; i++) {
      itens.push({ chave: `p${i + 1}`, rotulo: qtd === 1 ? (entrada > 0 ? 'Saldo' : 'Pagamento') : `Parcela ${i + 1}/${qtd}`, valor: Math.round((saldo / qtd) * 100) / 100, vencimento: datas[i] || null });
    }
  }
  return itens;
}

export function planoPagamento(lead: LeadPagamento): ParcelaPortal[] {
  const pagas: Record<string, string> = lead.parcelas_pagas && typeof lead.parcelas_pagas === 'object' ? lead.parcelas_pagas : {};
  const cobrancas = (Array.isArray(lead.cobrancas_manuais) ? lead.cobrancas_manuais : []).filter(c => !c.cancelada);
  const contrato = planoContrato(lead);

  // Sem Asaas: o plano do contrato, com o que a equipe marcou como pago (parcelas_pagas).
  if (cobrancas.length === 0) {
    const itens = contrato.map((p): ParcelaPortal => ({
      ...p, pago: Boolean(pagas[p.chave]), pagoEm: pagas[p.chave] || null, boletoUrl: null, origem: 'contrato',
      pagoManual: Boolean(pagas[p.chave]),
    }));
    return fecharComSaldo(itens, lead, pagas);
  }

  // Com boletos/Pix Asaas: encaixa cada boleto na parcela do contrato de mesmo vencimento
  // (ou, sem data igual, de mesmo valor no mesmo mês). Parcela sem boleto continua manual —
  // ex.: LD-3631 tinha boleto da entrada e das 5 de 10 mil, mas os 65 mil da entrega não.
  const livres = contrato.map(p => ({ ...p, usada: false }));
  const encaixe: (number | null)[] = cobrancas.map(c => {
    const venc = c.vencimento || '';
    const valor = Number(c.valor) || 0;
    const mesmoValor = (p: { valor: number }) => Math.abs(p.valor - valor) < 0.01;
    let idx = livres.findIndex(p => !p.usada && venc && p.vencimento === venc && mesmoValor(p));
    if (idx < 0) idx = livres.findIndex(p => !p.usada && p.chave === 'entrada' && mesmoValor(p));
    if (idx < 0) idx = livres.findIndex(p => !p.usada && mesmoValor(p) && venc && (p.vencimento || '').substring(0, 7) === venc.substring(0, 7));
    if (idx >= 0) livres[idx].usada = true;
    return idx >= 0 ? idx : null;
  });

  const deCobranca = (c: CobrancaAsaas, base: { chave: string; rotulo: string; valor: number; vencimento: string | null }): ParcelaPortal => {
    const pagoAsaas = Boolean(c.pago);
    const manual = !pagoAsaas && Boolean(pagas[base.chave]);
    return {
      ...base,
      pago: pagoAsaas || manual,
      pagoEm: pagoAsaas ? (c.dataPagamento || null) : (pagas[base.chave] || null),
      boletoUrl: pagoAsaas || manual ? null : (c.invoiceUrl || c.bankSlipUrl || null),
      origem: 'asaas', asaasPaymentId: c.asaasPaymentId || null, pagoPelaAsaas: pagoAsaas, pagoManual: manual,
    };
  };

  // Algum boleto não casou com o contrato (plano sem datas, boleto avulso, valor diferente):
  // mostra só os boletos, como antes — misturar daria parcela em dobro.
  if (encaixe.some(i => i === null)) {
    return fecharComSaldo(cobrancas
      .map((c, i) => deCobranca(c, {
        chave: c.asaasPaymentId || `c${i}`,
        rotulo: c.tipo === 'entrada' ? 'Entrada' : c.parcela ? `Parcela ${c.parcela}` : `Cobrança ${i + 1}`,
        valor: Number(c.valor) || 0, vencimento: c.vencimento || null,
      }))
      .sort((a, b) => (a.vencimento || '').localeCompare(b.vencimento || '')), lead, pagas, false);
  }

  const itens = contrato.map((p): ParcelaPortal => {
    const ic = encaixe.findIndex(i => i !== null && contrato[i].chave === p.chave);
    if (ic >= 0) return deCobranca(cobrancas[ic], { ...p, valor: Number(cobrancas[ic].valor) || p.valor, vencimento: cobrancas[ic].vencimento || p.vencimento });
    return { ...p, pago: Boolean(pagas[p.chave]), pagoEm: pagas[p.chave] || null, boletoUrl: null, origem: 'contrato', pagoManual: Boolean(pagas[p.chave]) };
  });
  return fecharComSaldo(itens, lead, pagas);
}

// O plano tem que fechar o valor da venda: o que sobrar (vendedor fez carnê só de parte do
// saldo, ou só gerou boleto da entrada) vira "Saldo restante", com baixa manual — senão a
// linha da venda em Contas a Receber mostraria menos do que o cliente deve.
function fecharComSaldo(itens: ParcelaPortal[], lead: LeadPagamento, pagas: Record<string, string>, naEntrega = true): ParcelaPortal[] {
  const total = Number(lead.valor_total) || 0;
  const soma = itens.reduce((s, p) => s + p.valor, 0);
  const falta = Math.round((total - soma) * 100) / 100;
  if (itens.length > 0 && falta > 1) {
    const ultimaData = itens.map(p => p.vencimento || '').filter(Boolean).sort().pop() || null;
    itens.push({
      chave: 'saldo', rotulo: 'Saldo restante', valor: falta, vencimento: ultimaData,
      pago: Boolean(pagas.saldo), pagoEm: pagas.saldo || null, boletoUrl: null, origem: 'contrato', pagoManual: Boolean(pagas.saldo),
    });
  }
  // Cláusula do contrato: a última parcela é paga na entrega do trailer.
  if (naEntrega && itens.length > 1) itens[itens.length - 1].rotulo += ' (na entrega)';
  return itens;
}

export function resumoPlano(itens: ParcelaPortal[]) {
  const total = itens.reduce((s, p) => s + p.valor, 0);
  const pago = itens.filter(p => p.pago).reduce((s, p) => s + p.valor, 0);
  const todosPagos = itens.length > 0 && itens.every(p => p.pago);
  const ultimoPagamento = itens.map(p => p.pagoEm || '').filter(Boolean).sort().pop() || null;
  return { total, pago, pendente: total - pago, todosPagos, ultimoPagamento, qtdPagas: itens.filter(p => p.pago).length };
}
