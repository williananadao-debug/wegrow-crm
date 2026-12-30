// Adicional por contrato eletrônico assinado (custo do DocuSeal repassado ao cliente da WeGrow).
//
// clientes_wegrow.preco_por_contrato > 0 liga a cobrança. No último dia do mês (cron nf-wegrow,
// antes do fechamento) o sistema conta os contratos do Rastreio (rastreio_contratos) assinados
// desde o último corte, soma quantidade × preço na mensalidade da competência seguinte (a
// cobrança da assinatura no Asaas) e guarda o lançamento em wegrow_adicionais. A nota fiscal do
// fechamento lê esse lançamento e sai com o valor somado.
//
// Idempotente: um lançamento por empresa/competência; refazer não soma de novo. O valor no
// Asaas é sempre mensalidade + adicional (nunca o valor atual + adicional).
import { SupabaseClient } from '@supabase/supabase-js';
import { asaasWegrow, competenciaLegivel, competenciaSeguinte } from '@/lib/nfWegrow';

const PAGOS = ['RECEIVED', 'CONFIRMED', 'RECEIVED_IN_CASH'];
const brl = (v: number) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const arred = (v: number) => Math.round(v * 100) / 100;

export type Adicional = {
  empresa_id: string; competencia: string; quantidade: number; valor_unitario: number; valor_total: number;
  periodo_de: string; periodo_ate: string; asaas_payment_id: string | null; status: string; erro: string | null;
};

// Começo do mês corrente no horário de Brasília (UTC−3), em ISO UTC
function inicioDoMesBR() {
  const br = new Date(Date.now() - 3 * 3600_000);
  return new Date(Date.UTC(br.getUTCFullYear(), br.getUTCMonth(), 1, 3)).toISOString();
}

// Onde a contagem começa: o fim do último lançamento ou, no primeiro, o começo deste mês
async function inicioDoPeriodo(db: SupabaseClient, empresaId: string) {
  const { data } = await db.from('wegrow_adicionais').select('periodo_ate')
    .eq('empresa_id', empresaId).eq('tipo', 'contratos').order('periodo_ate', { ascending: false }).limit(1).maybeSingle();
  return data?.periodo_ate || inicioDoMesBR();
}

async function contarContratos(db: SupabaseClient, empresaId: string, de: string, ate: string) {
  const { count } = await db.from('rastreio_contratos').select('id', { count: 'exact', head: true })
    .eq('empresa_id', empresaId).eq('status', 'assinado').gt('assinado_em', de).lte('assinado_em', ate);
  return count || 0;
}

/** Prévia para a tela: contratos assinados desde o último corte e quanto vai somar. */
export async function previaAdicional(db: SupabaseClient, empresaId: string) {
  const { data: billing } = await db.from('clientes_wegrow').select('preco_por_contrato').eq('empresa_id', empresaId).maybeSingle();
  const preco = Number(billing?.preco_por_contrato || 0);
  const de = await inicioDoPeriodo(db, empresaId);
  const quantidade = await contarContratos(db, empresaId, de, new Date().toISOString());
  const { data: historico } = await db.from('wegrow_adicionais').select('*')
    .eq('empresa_id', empresaId).eq('tipo', 'contratos').order('competencia', { ascending: false }).limit(12);
  return { preco, desde: de, quantidade, valor: arred(quantidade * preco), competencia: competenciaSeguinte(), historico: historico || [] };
}

/** Valor do adicional já lançado numa competência (a nota fiscal soma isso). */
export async function adicionalDaCompetencia(db: SupabaseClient, empresaId: string, competencia: string) {
  const { data } = await db.from('wegrow_adicionais').select('quantidade, valor_unitario, valor_total')
    .eq('empresa_id', empresaId).eq('competencia', competencia).eq('tipo', 'contratos').maybeSingle();
  return data && Number(data.valor_total) > 0 ? data : null;
}

export function textoAdicional(a: { quantidade: number; valor_unitario: number; valor_total: number }) {
  return `Inclui ${a.quantidade} contrato${a.quantidade === 1 ? '' : 's'} eletrônico${a.quantidade === 1 ? '' : 's'} assinado${a.quantidade === 1 ? '' : 's'} × ${brl(a.valor_unitario)} = ${brl(a.valor_total)}.`;
}

// Cobrança da assinatura que vence na competência
async function cobrancaDaCompetencia(subscriptionId: string, competencia: string) {
  const r = await asaasWegrow('GET', `/subscriptions/${subscriptionId}/payments?limit=24`);
  return (r.data || []).find((pg: any) => String(pg.dueDate || '').startsWith(competencia) && !pg.deleted) || null;
}

// Coloca no Asaas o valor mensalidade + adicional na cobrança (só se ainda não foi paga)
async function aplicarNoAsaas(db: SupabaseClient, empresaId: string, pg: any, mensalidade: number, a: { quantidade: number; valor_unitario: number; valor_total: number }, competencia: string) {
  if (PAGOS.includes(pg.status)) throw new Error('a mensalidade já foi paga — o adicional não entrou nela');
  const valor = arred(mensalidade + Number(a.valor_total));
  const descricaoBase = String(pg.description || `Assinatura WeGrow`).split(' · Inclui ')[0];
  const novo = await asaasWegrow('PUT', `/payments/${pg.id}`, {
    value: valor, dueDate: pg.dueDate, billingType: pg.billingType,
    description: `${descricaoBase} · ${textoAdicional(a)}`.substring(0, 500),
  });
  const { registrarPagamento } = await import('@/lib/cobrancaWegrow');
  await registrarPagamento(db, novo, empresaId).catch(e => console.error('[adicionalContratos] registrar', e));
  console.log(`[adicionalContratos] empresa=${empresaId} competencia=${competencia} contratos=${a.quantidade} valor=${valor}`);
  return novo;
}

/**
 * Fechamento do adicional de uma empresa para a competência (padrão: a seguinte). Conta os
 * contratos até agora, grava o lançamento e soma na cobrança da assinatura.
 */
export async function lancarAdicionalEmpresa(db: SupabaseClient, empresaId: string, competencia = competenciaSeguinte()) {
  const { data: billing } = await db.from('clientes_wegrow')
    .select('preco_por_contrato, valor_mensal, asaas_subscription_id, assinatura_status, cobranca_por_emissora')
    .eq('empresa_id', empresaId).maybeSingle();
  const preco = Number(billing?.preco_por_contrato || 0);
  if (!preco) return { ok: true as const, ignorado: 'sem preço por contrato' };

  const { data: jaTem } = await db.from('wegrow_adicionais').select('*')
    .eq('empresa_id', empresaId).eq('competencia', competencia).eq('tipo', 'contratos').maybeSingle();

  let lanc: any = jaTem;
  if (!lanc) {
    const de = await inicioDoPeriodo(db, empresaId);
    const ate = new Date().toISOString();
    const quantidade = await contarContratos(db, empresaId, de, ate);
    const { data, error } = await db.from('wegrow_adicionais').insert({
      empresa_id: empresaId, competencia, tipo: 'contratos', periodo_de: de, periodo_ate: ate,
      quantidade, valor_unitario: preco, valor_total: arred(quantidade * preco), status: quantidade ? 'pendente' : 'sem_contratos',
    }).select().single();
    if (error) return { ok: false as const, erro: error.message };
    lanc = data;
  }
  if (!Number(lanc.valor_total) || lanc.status === 'aplicado') return { ok: true as const, lancamento: lanc };

  // Com um Pix por emissora o valor entra nas cobranças separadas, criadas no fechamento da nota
  if (billing?.cobranca_por_emissora) {
    await db.from('wegrow_adicionais').update({ status: 'aplicado', erro: null }).eq('id', lanc.id);
    return { ok: true as const, lancamento: { ...lanc, status: 'aplicado' } };
  }

  try {
    if (!billing?.asaas_subscription_id || billing.assinatura_status !== 'ativa') throw new Error('cliente sem assinatura ativa no Asaas');
    const pg = await cobrancaDaCompetencia(billing.asaas_subscription_id, competencia);
    if (!pg) throw new Error(`nenhuma mensalidade vencendo em ${competenciaLegivel(competencia)}`);
    await aplicarNoAsaas(db, empresaId, pg, Number(billing.valor_mensal || 0), lanc, competencia);
    await db.from('wegrow_adicionais').update({ status: 'aplicado', asaas_payment_id: pg.id, erro: null }).eq('id', lanc.id);
    return { ok: true as const, lancamento: { ...lanc, status: 'aplicado', asaas_payment_id: pg.id } };
  } catch (err: any) {
    await db.from('wegrow_adicionais').update({ status: 'erro', erro: err.message }).eq('id', lanc.id);
    return { ok: false as const, erro: err.message, lancamento: lanc };
  }
}

/** Cron do último dia do mês: todas as empresas com preço por contrato. */
export async function lancarAdicionaisMes(db: SupabaseClient, competencia = competenciaSeguinte()) {
  const resultado = { competencia, lancados: 0, erros: [] as string[] };
  const { data: clientes } = await db.from('clientes_wegrow').select('empresa_id, razao_social').gt('preco_por_contrato', 0);
  for (const c of clientes || []) {
    const r = await lancarAdicionalEmpresa(db, c.empresa_id, competencia);
    if (!r.ok) resultado.erros.push(`${c.razao_social || c.empresa_id}: ${r.erro}`);
    else if ('lancamento' in r && Number(r.lancamento?.valor_total) > 0) resultado.lancados++;
  }
  return resultado;
}

/**
 * Depois de mexer na assinatura (valor/forma), o Asaas volta as mensalidades em aberto ao valor
 * da assinatura: recoloca o adicional já lançado nelas.
 */
export async function reaplicarAdicionais(db: SupabaseClient, empresaId: string) {
  const { data: lancs } = await db.from('wegrow_adicionais').select('*')
    .eq('empresa_id', empresaId).eq('tipo', 'contratos').eq('status', 'aplicado').not('asaas_payment_id', 'is', null).gt('valor_total', 0);
  if (!lancs?.length) return;
  const { data: billing } = await db.from('clientes_wegrow').select('valor_mensal').eq('empresa_id', empresaId).maybeSingle();
  for (const l of lancs) {
    try {
      const pg = await asaasWegrow('GET', `/payments/${l.asaas_payment_id}`);
      if (pg.deleted || PAGOS.includes(pg.status)) continue;
      const esperado = arred(Number(billing?.valor_mensal || 0) + Number(l.valor_total));
      if (Math.abs(Number(pg.value) - esperado) < 0.01) continue;
      await aplicarNoAsaas(db, empresaId, pg, Number(billing?.valor_mensal || 0), l, l.competencia);
    } catch (err) { console.error('[adicionalContratos] reaplicar', err); }
  }
}
