// NFS-e da própria WeGrow (mensalidade de quem assina o sistema), emitida pela conta Asaas
// da WeGrow (ASAAS_API_KEY) e enviada por e-mail pro financeiro do cliente. Não confundir com
// /api/financeiro/nfse, que é o TENANT emitindo nota pros clientes DELE na conta Asaas dele.
//
// Fluxo: emitirNfWegrow() cria a nota no Asaas (que transmite pra prefeitura/Portal Nacional);
// ela nasce SCHEDULED e vira AUTHORIZED em minutos — sincronizarNfWegrow() (webhook, cron
// diário ou abrir a tela de Notas fiscais) pega o número/PDF e manda o e-mail uma única vez.
import { SupabaseClient } from '@supabase/supabase-js';

// Chave de sandbox do Asaas começa com "$aact_hmlg_" — e só funciona no endereço de sandbox
// (no de produção volta "chave de API inválida"). Escolhe o endereço pela própria chave.
function asaasBase(chave: string) {
  return chave.startsWith('$aact_hmlg_') ? 'https://api-sandbox.asaas.com/v3' : 'https://api.asaas.com/v3';
}

export function ambienteAsaasWegrow(): 'sandbox' | 'producao' | null {
  const chave = (process.env.ASAAS_API_KEY || '').trim();
  if (!chave) return null;
  return chave.startsWith('$aact_hmlg_') ? 'sandbox' : 'producao';
}

export async function asaasWegrow(method: string, path: string, body?: any) {
  const chave = (process.env.ASAAS_API_KEY || '').trim();
  if (!chave) throw new Error('ASAAS_API_KEY não configurada no servidor.');
  const res = await fetch(`${asaasBase(chave)}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', access_token: chave, 'User-Agent': 'WeGrow-Admin/1.0' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.errors?.[0]?.description || JSON.stringify(data));
  return data;
}

export type ConfigNf = {
  ativo: boolean;
  municipal_service_id: string | null;
  municipal_service_code: string;
  municipal_service_name: string;
  descricao: string;
  observacoes: string | null;
  iss: number;
  retain_iss: boolean;
  enviar_email: boolean;
  // 'pagamento' = emite quando o cliente paga · 'fim_mes' = último dia do mês, nota da competência
  // seguinte + e-mail com o Pix (migration 20261125160000)
  emitir_em?: 'pagamento' | 'fim_mes';
};

export async function carregarConfigNf(db: SupabaseClient): Promise<ConfigNf | null> {
  const { data } = await db.from('wegrow_nfse_config').select('*').eq('id', 1).maybeSingle();
  return data as ConfigNf | null;
}

// 'AAAA-MM' → 'MM/AAAA' (como a competência aparece na descrição da nota)
export function competenciaLegivel(c: string) {
  const [a, m] = c.split('-');
  return `${m}/${a}`;
}

export function preencherDescricao(modelo: string, competencia: string, empresa: string) {
  return modelo.replaceAll('{competencia}', competenciaLegivel(competencia)).replaceAll('{empresa}', empresa);
}

// Cópia oculta dos e-mails de nota para o dono da WeGrow: NF_EMAIL_COPIA ou o e-mail da conta Asaas da WeGrow.
let emailCopiaCache: string | null | undefined;
async function emailCopiaNf(): Promise<string | null> {
  if (process.env.NF_EMAIL_COPIA) return process.env.NF_EMAIL_COPIA;
  if (emailCopiaCache !== undefined) return emailCopiaCache ?? null;
  try { emailCopiaCache = (await asaasWegrow('GET', '/myAccount'))?.email || null; } catch { emailCopiaCache = null; }
  return emailCopiaCache ?? null;
}
/** "a@x.com, b@y.com" (vírgula, ponto e vírgula ou espaço) → lista de e-mails válidos, sem repetir. */
export function listaEmails(s: string | null | undefined): string[] {
  return [...new Set(String(s || '').toLowerCase().split(/[,;\s]+/).map(e => e.trim()).filter(e => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)))];
}
const comCopia = async (para: string) => { const c = await emailCopiaNf(); return c && !listaEmails(para).includes(c.toLowerCase()) ? { bcc: [c] } : {}; };

const STATUS_PAGOS_PIX = ['RECEIVED', 'CONFIRMED', 'RECEIVED_IN_CASH'];
const STATUS_FINAIS_RUINS = ['CANCELED', 'ERROR', 'CANCELLATION_DENIED'];

type Resultado = { ok: true; nota: any; notas?: any[]; jaExistia?: boolean; avisos?: string[] } | { ok: false; erro: string };

// Quem recebe a nota. Normalmente o próprio cliente; com nf_por_emissora (ex.: Demais FM) é
// cada emissora de Unidades, com a razão social e o CNPJ dela e o valor mensal dividido.
// adicional: contratos eletrônicos (ver adicionalContratos) — fica fora do split do parceiro e entra cheio na nota da WeGrow
type Tomador = { unidadeId: string | null; nome: string; cnpj: string; valorCheio: number; emissora?: string; paymentId?: string | null; adicional?: number; textoAdicional?: string };

// Cliente do Asaas pelo CNPJ (cria se não existir)
async function clienteAsaasPorCnpj(cnpj: string, nome: string, email: string | null) {
  const busca = await asaasWegrow('GET', `/customers?cpfCnpj=${cnpj}`);
  const existente = busca.data?.[0]?.id as string | undefined;
  const { completarEnderecoSeFaltar, enderecoParaAsaas } = await import('@/lib/enderecoAsaas');
  if (existente) { await completarEnderecoSeFaltar(asaasWegrow, existente, cnpj); return existente; }
  return (await asaasWegrow('POST', '/customers', { name: nome, cpfCnpj: cnpj, ...emailsAsaas(email), ...(await enderecoParaAsaas(cnpj)), notificationDisabled: true })).id as string;
}

/** Campos de e-mail do cliente no Asaas: o primeiro em email, os outros em additionalEmails. */
export function emailsAsaas(s: string | null | undefined) {
  const [email, ...outros] = listaEmails(s);
  return { email: email || undefined, ...(outros.length ? { additionalEmails: outros.join(',') } : {}) };
}

/**
 * Cobrança separada por emissora (clientes_wegrow.cobranca_por_emissora, ex.: Demais FM): em vez
 * do boleto único da assinatura, cada CNPJ recebe o próprio Pix com a sua parte. A mensalidade da
 * assinatura daquele mês é apagada no Asaas depois que as cobranças por emissora existem.
 * Idempotente: se já criou antes (refazer o fechamento), reaproveita. Se a mensalidade já foi
 * paga, não separa nada.
 */
async function separarCobrancaPorEmissora(db: SupabaseClient, empresaId: string, competencia: string, tomadores: Tomador[],
  paymentIdAssinatura: string | null | undefined, parceiroId: string | null, email: string | null) {
  const { montarSplit, carregarConfigCobranca, registrarPagamento } = await import('@/lib/cobrancaWegrow');
  const pgAss = paymentIdAssinatura ? await asaasWegrow('GET', `/payments/${paymentIdAssinatura}`) : null;
  if (pgAss && STATUS_PAGOS_PIX.includes(pgAss.status)) return;

  // Cobranças avulsas já criadas para esta competência (externalReference = empresa)
  const lista = await asaasWegrow('GET', `/payments?externalReference=${empresaId}&limit=100`);
  const avulsas = (lista.data || []).filter((pg: any) => !pg.deleted && !pg.subscription && String(pg.dueDate || '').startsWith(competencia));
  const vencimento = pgAss?.dueDate || avulsas[0]?.dueDate;
  if (!vencimento) throw new Error(`nenhuma cobrança vencendo em ${competenciaLegivel(competencia)}`);

  const config = await carregarConfigCobranca(db);
  for (const t of tomadores) {
    const customer = await clienteAsaasPorCnpj(t.cnpj, t.nome, email);
    const existente = avulsas.find((pg: any) => pg.customer === customer);
    if (existente) { t.paymentId = existente.id; continue; }
    const { split } = await montarSplit(db, parceiroId, t.valorCheio);
    const pg = await asaasWegrow('POST', '/payments', {
      customer, billingType: 'PIX', value: Math.round((t.valorCheio + (t.adicional || 0)) * 100) / 100, dueDate: vencimento,
      description: `Mensalidade WeGrow ${competenciaLegivel(competencia)} — ${t.emissora || t.nome}${t.textoAdicional ? ` · ${t.textoAdicional}` : ''}`,
      externalReference: empresaId,
      fine: { value: Number(config.multa_pct) || 0 }, interest: { value: Number(config.juros_mes_pct) || 0 },
      ...(split.length ? { split } : {}),
    });
    t.paymentId = pg.id;
    await registrarPagamento(db, pg, empresaId).catch(e => console.error('[nfWegrow] registrar avulsa', e));
  }
  // Tira o boleto único do mês (só depois de todas as cobranças separadas existirem)
  if (pgAss && !pgAss.deleted && tomadores.every(t => t.paymentId)) {
    await asaasWegrow('DELETE', `/payments/${pgAss.id}`);
    await registrarPagamento(db, { ...pgAss, deleted: true }, empresaId).catch(e => console.error('[nfWegrow] registrar apagada', e));
  }
}

// "Pagamento via Pix: <link> — vencimento dd/mm/aaaa" para a observação da nota
async function obsDoPagamento(paymentId: string | null | undefined, sufixo = '') {
  if (!paymentId) return '';
  try {
    const pg = await asaasWegrow('GET', `/payments/${paymentId}`);
    if (!pg?.invoiceUrl || STATUS_PAGOS_PIX.includes(pg.status)) return '';
    const [a, m, d] = String(pg.dueDate || '').split('-');
    const venc = d ? ` — vencimento ${d}/${m}/${a}` : '';
    return `Pagamento via Pix: ${pg.invoiceUrl}${venc}${sufixo ? ` ${sufixo}` : ''}.`;
  } catch (err) {
    console.error('[nfWegrow] link de pagamento', err);
    return '';
  }
}

export async function emitirNfWegrow(db: SupabaseClient, p: {
  empresaId: string; competencia?: string; paymentId?: string | null; origem: 'manual' | 'pagamento_recebido' | 'webhook' | 'cron' | 'fim_mes';
}): Promise<Resultado> {
  const config = await carregarConfigNf(db);
  if (!config) return { ok: false, erro: 'Modelo da nota não configurado — rode a migration 20261030120000_nf_wegrow.sql.' };
  // Automático só com a chave ligada; o botão "Emitir agora" (manual) funciona sempre.
  if (p.origem !== 'manual' && !config.ativo) return { ok: false, erro: 'Emissão automática desligada.' };
  // No modo "fim do mês" a nota já saiu antes do vencimento: pagamento recebido não emite outra.
  const modoFimMes = config.emitir_em === 'fim_mes';
  if (modoFimMes && p.origem !== 'manual' && p.origem !== 'fim_mes') return { ok: false, erro: 'As notas saem no último dia do mês.' };
  if (!modoFimMes && p.origem === 'fim_mes') return { ok: false, erro: 'Emissão no fim do mês desligada.' };

  const competencia = p.competencia || new Date().toISOString().substring(0, 7);

  const [{ data: empresa }, { data: billing }] = await Promise.all([
    db.from('empresas').select('nome, parceiro_id').eq('id', p.empresaId).maybeSingle(),
    db.from('clientes_wegrow').select('*').eq('empresa_id', p.empresaId).maybeSingle(),
  ]);
  const valorMensal = Number(billing?.valor_mensal || 0);
  const email = billing?.email_financeiro || billing?.contrato_signer_email || null;

  let tomadores: Tomador[];
  if (billing?.nf_por_emissora) {
    const { data: unidades } = await db.from('unidades').select('id, nome, razao_social, cnpj').eq('empresa_id', p.empresaId).order('nome');
    const validas = (unidades || []).filter(u => u.razao_social && String(u.cnpj || '').replace(/\D/g, '').length === 14);
    if (!validas.length) return { ok: false, erro: 'Cliente marcado para uma nota por emissora, mas nenhuma emissora tem razão social e CNPJ em Unidades.' };
    // Divide em centavos; a diferença do arredondamento fica na última emissora
    const parte = Math.floor(valorMensal * 100 / validas.length) / 100;
    tomadores = validas.map((u, i) => ({
      unidadeId: u.id, nome: u.razao_social, cnpj: String(u.cnpj).replace(/\D/g, ''), emissora: u.nome,
      valorCheio: i === validas.length - 1 ? Math.round((valorMensal - parte * (validas.length - 1)) * 100) / 100 : parte,
    }));
  } else {
    tomadores = [{ unidadeId: null, nome: billing?.razao_social || empresa?.nome, cnpj: String(billing?.cnpj || '').replace(/\D/g, ''), valorCheio: valorMensal }];
  }

  // Adicional por contrato assinado lançado para esta competência: entra na última nota
  const { adicionalDaCompetencia, textoAdicional } = await import('@/lib/adicionalContratos');
  const adic = await adicionalDaCompetencia(db, p.empresaId, competencia);
  if (adic) {
    const ult = tomadores[tomadores.length - 1];
    ult.adicional = Number(adic.valor_total);
    ult.textoAdicional = textoAdicional(adic);
  }

  // Modelo fiscal com parceiro (aprovado em 03/11/2026): cada empresa emite a nota da sua parte
  // direto para a rádio. A WeGrow fatura só a licença (100% − comissão do parceiro); o parceiro
  // fatura os serviços dele (implantação, treinamento, suporte). O Asaas divide o pagamento.
  let pctWegrow = 100, obsParceiro = '';
  if (empresa?.parceiro_id) {
    const { data: parceiro } = await db.from('parceiros').select('nome, comissao_pct, ativo').eq('id', empresa.parceiro_id).maybeSingle();
    const pct = Number(parceiro?.comissao_pct) || 0;
    if (parceiro?.ativo !== false && pct > 0 && pct < 100) {
      pctWegrow = 100 - pct;
      obsParceiro = `Valor referente à licença de uso do software WeGrow. Os serviços de implantação, treinamento e suporte são faturados pela ${parceiro?.nome || 'empresa parceira'} em nota própria.`;
    }
  }

  // Cobrança separada por CNPJ (um Pix por emissora) — ver separarCobrancaPorEmissora
  const separada = !!billing?.cobranca_por_emissora && !!billing?.nf_por_emissora && tomadores.length > 1;
  if (separada) {
    try { await separarCobrancaPorEmissora(db, p.empresaId, competencia, tomadores, p.paymentId, empresa?.parceiro_id || null, email); }
    catch (err: any) { return { ok: false, erro: `Cobrança por emissora: ${err.message}` }; }
  }

  // Link de pagamento do Asaas na observação da nota (baixa automática quando o cliente paga)
  let obsPix = '';
  if (!separada && p.paymentId) {
    let valorUnico = '';
    if (tomadores.length > 1) {
      try { const pg = await asaasWegrow('GET', `/payments/${p.paymentId}`); valorUnico = `(cobrança única de R$ ${Number(pg.value).toFixed(2).replace('.', ',')} referente às ${tomadores.length} notas)`; }
      catch { /* sem o valor, vai sem a frase */ }
    }
    obsPix = await obsDoPagamento(p.paymentId, valorUnico);
  }

  const notas: any[] = [], erros: string[] = [];
  let todasJaExistiam = true;
  for (const t of tomadores) {
    const obs = separada ? await obsDoPagamento(t.paymentId) : obsPix;
    const valorNota = Math.round(t.valorCheio * pctWegrow) / 100 + (t.adicional || 0);
    const r = await emitirParaTomador(db, config, p, competencia, t, Math.round(valorNota * 100) / 100, [obsParceiro, obs].filter(Boolean).join(' '), email, tomadores.length > 1 || !!billing?.nf_por_emissora);
    if (r.ok) { notas.push(r.nota); if (!r.jaExistia) todasJaExistiam = false; }
    else erros.push(t.emissora ? `${t.emissora}: ${r.erro}` : r.erro);
  }
  if (!notas.length) return { ok: false, erro: erros.join(' · ') };
  return { ok: true, nota: notas[0], notas, jaExistia: todasJaExistiam, avisos: erros.length ? erros : undefined };
}

async function emitirParaTomador(db: SupabaseClient, config: ConfigNf, p: { empresaId: string; paymentId?: string | null; origem: string },
  competencia: string, t: Tomador, valor: number, obsParceiro: string, email: string | null, porEmissora: boolean,
): Promise<{ ok: true; nota: any; jaExistia?: boolean } | { ok: false; erro: string }> {
  let q = db.from('wegrow_notas_fiscais').select('*')
    .eq('empresa_id', p.empresaId).eq('competencia', competencia).not('status', 'in', `(${STATUS_FINAIS_RUINS.join(',')})`);
  if (porEmissora) q = q.eq('unidade_id', t.unidadeId);
  const { data: jaTem } = await q.limit(1).maybeSingle();
  if (jaTem) return { ok: true, nota: jaTem, jaExistia: true };

  // unidade_id/tomador só existem depois da migration 20261103140000; a nota única não usa
  const extra = porEmissora ? { unidade_id: t.unidadeId, tomador: `${t.emissora} · ${t.nome}` } : {};
  // Com uma nota por emissora e boleto único (no CNPJ do cadastro), a nota não se vincula a ele;
  // com cobrança por emissora, cada nota fica ligada ao Pix da sua emissora.
  const paymentId = t.paymentId || (porEmissora ? null : p.paymentId || null);

  const registrarErro = async (erro: string) => {
    await db.from('wegrow_notas_fiscais').insert({ empresa_id: p.empresaId, competencia, valor, status: 'ERROR', erro, email_para: email, origem: p.origem, asaas_payment_id: paymentId, ...extra });
    return { ok: false as const, erro };
  };

  if (!t.nome || !t.cnpj) return registrarErro('Falta razão social ou CNPJ do cliente (aba Documentos/Faturamento).');
  if (!valor) return registrarErro('Falta o valor mensal (aba Faturamento).');

  try {
    // O cliente do Asaas fica salvo só para a nota única; por emissora, procura pelo CNPJ de cada uma
    let customerId: string | undefined;
    if (!porEmissora) {
      const { data } = await db.from('clientes_wegrow').select('asaas_customer_id').eq('empresa_id', p.empresaId).maybeSingle();
      customerId = data?.asaas_customer_id || undefined;
    }
    if (!customerId) {
      customerId = await clienteAsaasPorCnpj(t.cnpj, t.nome, email);
      if (!porEmissora) await db.from('clientes_wegrow').update({ asaas_customer_id: customerId }).eq('empresa_id', p.empresaId);
    }

    const invoice = await asaasWegrow('POST', '/invoices', {
      ...(paymentId ? { payment: paymentId } : { customer: customerId }),
      serviceDescription: preencherDescricao(config.descricao, competencia, t.nome) + (porEmissora ? `\nEmissora: ${t.emissora}` : '') + (t.textoAdicional ? `\n${t.textoAdicional}` : ''),
      observations: [config.observacoes, obsParceiro].filter(Boolean).join(' '),
      externalReference: `${p.empresaId}:${competencia}${porEmissora ? `:${t.unidadeId}` : ''}`,
      value: valor,
      deductions: 0,
      effectiveDate: new Date().toISOString().substring(0, 10),
      ...(config.municipal_service_id
        ? { municipalServiceId: config.municipal_service_id }
        : { municipalServiceCode: config.municipal_service_code, municipalServiceName: config.municipal_service_name }),
      taxes: { retainIss: config.retain_iss, iss: Number(config.iss) || 0, pis: 0, cofins: 0, csll: 0, inss: 0, ir: 0 },
    });

    const { data: nota } = await db.from('wegrow_notas_fiscais').insert({
      empresa_id: p.empresaId, competencia, valor, asaas_invoice_id: invoice.id, asaas_payment_id: paymentId,
      status: invoice.status || 'SCHEDULED', numero: invoice.number || null, pdf_url: invoice.pdfUrl || null, xml_url: invoice.xmlUrl || null,
      email_para: email, origem: p.origem, ...extra,
    }).select().single();

    console.log(`[nfWegrow] emitida empresa=${p.empresaId} competencia=${competencia}${porEmissora ? ` unidade=${t.unidadeId}` : ''} invoice=${invoice.id} status=${invoice.status}`);
    if (nota && invoice.status === 'AUTHORIZED') await enviarEmailSePreciso(db, nota, config, porEmissora ? `${t.nome} (${t.emissora})` : t.nome);
    return { ok: true, nota };
  } catch (err: any) {
    console.error('[nfWegrow] erro ao emitir', err);
    return registrarErro(`Asaas: ${err.message}`);
  }
}

// Atualiza a nota com o que o Asaas tem agora (status, número, PDF/XML) e, se acabou de ser
// autorizada, manda o e-mail pro cliente. `invoice` já vem pronto quando é o webhook.
export async function sincronizarNfWegrow(db: SupabaseClient, nota: any, invoice?: any) {
  const inv = invoice || await asaasWegrow('GET', `/invoices/${nota.asaas_invoice_id}`);
  const patch = {
    status: inv.status,
    numero: inv.number || nota.numero,
    pdf_url: inv.pdfUrl || nota.pdf_url,
    xml_url: inv.xmlUrl || nota.xml_url,
    erro: inv.status === 'ERROR' ? (inv.statusDescription || 'Prefeitura recusou a nota.') : null,
    updated_at: new Date().toISOString(),
  };
  const { data: atualizada } = await db.from('wegrow_notas_fiscais').update(patch).eq('id', nota.id).select().single();
  if (atualizada?.status === 'AUTHORIZED') {
    const config = await carregarConfigNf(db);
    const { data: billing } = await db.from('clientes_wegrow').select('razao_social').eq('empresa_id', nota.empresa_id).maybeSingle();
    const { data: empresa } = await db.from('empresas').select('nome').eq('id', nota.empresa_id).maybeSingle();
    // Nota por emissora guarda o tomador ("DEMAIS FM 104,7 · REDE SERRANA…")
    const [emissora, razao] = String(atualizada.tomador || '').split(' · ');
    const cliente = razao ? `${razao} (${emissora})` : billing?.razao_social || empresa?.nome || '';
    if (config) await enviarEmailSePreciso(db, atualizada, config, cliente);
  }
  return atualizada;
}

// Notas ainda em andamento no Asaas — usadas pelo cron e ao abrir a tela.
export async function sincronizarPendentesNfWegrow(db: SupabaseClient) {
  const { data: pendentes } = await db.from('wegrow_notas_fiscais').select('*')
    .not('asaas_invoice_id', 'is', null)
    .or('status.in.(SCHEDULED,SYNCHRONIZED,PROCESSING_CANCELLATION),and(status.eq.AUTHORIZED,email_enviado_em.is.null)')
    .limit(50);
  let atualizadas = 0;
  for (const n of pendentes || []) {
    try { await sincronizarNfWegrow(db, n); atualizadas++; } catch (err) { console.error('[nfWegrow] sync', n.id, err); }
  }
  return atualizadas;
}

async function enviarEmailSePreciso(db: SupabaseClient, nota: any, config: ConfigNf, cliente: string) {
  if (!config.enviar_email || nota.email_enviado_em || !nota.email_para || !nota.pdf_url) return;
  // Nota do fechamento do mês: um e-mail só com todas as notas do cliente + o Pix
  if (nota.origem === 'fim_mes') return enviarFechamentoMes(db, nota.empresa_id, nota.competencia);
  if (!process.env.RESEND_API_KEY) return;
  try {
    const { Resend } = await import('resend');
    const resend = new Resend(process.env.RESEND_API_KEY);
    const valor = Number(nota.valor).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    const comp = competenciaLegivel(nota.competencia);
    await resend.emails.send({
      from: process.env.RESEND_FROM_EMAIL || 'WeGrow <onboarding@resend.dev>',
      to: listaEmails(nota.email_para),
      ...(await comCopia(nota.email_para)),
      subject: `Nota fiscal WeGrow — ${comp}${nota.numero ? ` · NFS-e nº ${nota.numero}` : ''}`,
      html: `
<!DOCTYPE html>
<html lang="pt-br"><head><meta charset="UTF-8"></head>
<body style="margin:0;padding:0;background:#0b1120;font-family:Arial,sans-serif">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#0b1120;padding:40px 20px"><tr><td align="center">
    <table width="520" cellpadding="0" cellspacing="0" style="background:#0f172a;border-radius:16px;overflow:hidden;border:1px solid #1e293b;max-width:100%">
      <tr><td style="background:#22c55e;padding:24px 32px">
        <span style="font-size:22px;font-weight:900;font-style:italic;color:#0f172a;letter-spacing:-1px">WEGROW</span>
      </td></tr>
      <tr><td style="padding:32px">
        <p style="margin:0 0 8px;font-size:20px;font-weight:900;color:#fff">Sua nota fiscal chegou</p>
        <p style="margin:0 0 24px;font-size:14px;color:#94a3b8;line-height:1.6">
          Segue a NFS-e referente à mensalidade WeGrow de <strong style="color:#fff">${cliente}</strong>.
        </p>
        <table width="100%" cellpadding="0" cellspacing="0" style="background:#0b1120;border-radius:12px;border:1px solid #1e293b;margin-bottom:24px">
          <tr><td style="padding:14px 20px;border-bottom:1px solid #1e293b">
            <p style="margin:0 0 4px;font-size:10px;font-weight:900;color:#475569;text-transform:uppercase;letter-spacing:1px">Competência</p>
            <p style="margin:0;font-size:15px;font-weight:700;color:#fff">${comp}</p>
          </td></tr>
          ${nota.numero ? `<tr><td style="padding:14px 20px;border-bottom:1px solid #1e293b">
            <p style="margin:0 0 4px;font-size:10px;font-weight:900;color:#475569;text-transform:uppercase;letter-spacing:1px">NFS-e nº</p>
            <p style="margin:0;font-size:15px;font-weight:700;color:#fff">${nota.numero}</p>
          </td></tr>` : ''}
          <tr><td style="padding:14px 20px">
            <p style="margin:0 0 4px;font-size:10px;font-weight:900;color:#475569;text-transform:uppercase;letter-spacing:1px">Valor</p>
            <p style="margin:0;font-size:20px;font-weight:900;color:#22c55e">${valor}</p>
          </td></tr>
        </table>
        <a href="${nota.pdf_url}" style="display:inline-block;background:#22c55e;color:#0f172a;font-weight:900;font-size:13px;text-transform:uppercase;letter-spacing:1px;padding:14px 28px;border-radius:10px;text-decoration:none">Baixar nota (PDF)</a>
        ${nota.xml_url ? `<p style="margin:16px 0 0;font-size:12px"><a href="${nota.xml_url}" style="color:#94a3b8">Baixar XML</a></p>` : ''}
      </td></tr>
      <tr><td style="padding:16px 32px;border-top:1px solid #1e293b">
        <p style="margin:0;font-size:10px;color:#334155;text-align:center">WeGrow · Willian da Silva Anadao Tecnologia da Informação LTDA</p>
      </td></tr>
    </table>
  </td></tr></table>
</body></html>`,
    });
    await db.from('wegrow_notas_fiscais').update({ email_enviado_em: new Date().toISOString() }).eq('id', nota.id);
    console.log(`[nfWegrow] e-mail enviado nota=${nota.id} para=${nota.email_para}`);
  } catch (err) {
    console.error('[nfWegrow] falha ao enviar e-mail', err);
  }
}

// ─── Fechamento do mês (emitir_em = 'fim_mes') ────────────────────────────────────────────────
// No último dia do mês: para cada cliente com assinatura ativa, emite a nota da competência
// SEGUINTE (a mensalidade que vence no mês que começa) vinculada à cobrança do Asaas e, quando
// todas as notas dele forem autorizadas, manda UM e-mail com as notas e o Pix.

const UM_DIA = 24 * 60 * 60 * 1000;
// "Agora" no horário de Brasília (UTC−3, sem horário de verão) para comparar datas
const agoraBR = () => new Date(Date.now() - 3 * 60 * 60 * 1000);

export function ehUltimoDiaDoMesBR(d = agoraBR()) {
  return new Date(d.getTime() + UM_DIA).getUTCDate() === 1;
}

export function competenciaSeguinte(d = agoraBR()) {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)).toISOString().substring(0, 7);
}

const PAGOS = ['RECEIVED', 'CONFIRMED', 'RECEIVED_IN_CASH'];

// Cobrança da assinatura que vence na competência ('AAAA-MM')
async function cobrancaDaCompetencia(subscriptionId: string, competencia: string) {
  const r = await asaasWegrow('GET', `/subscriptions/${subscriptionId}/payments?limit=24`);
  return (r.data || []).find((pg: any) => String(pg.dueDate || '').startsWith(competencia) && !pg.deleted) || null;
}

export async function emitirFechamentoMes(db: SupabaseClient, competencia = competenciaSeguinte()) {
  const resultado = { competencia, emitidas: 0, erros: [] as string[] };
  const { data: clientes } = await db.from('clientes_wegrow')
    .select('empresa_id, asaas_subscription_id, razao_social, cobranca_por_emissora').eq('assinatura_status', 'ativa').not('asaas_subscription_id', 'is', null);
  for (const c of clientes || []) {
    const nome = c.razao_social || c.empresa_id;
    try {
      const pg = await cobrancaDaCompetencia(c.asaas_subscription_id, competencia);
      // Com cobrança por emissora a mensalidade da assinatura é apagada depois de separada: ao
      // refazer, segue sem ela (as cobranças por emissora são achadas pela referência).
      if (!pg && !c.cobranca_por_emissora) { resultado.erros.push(`${nome}: nenhuma cobrança vencendo em ${competenciaLegivel(competencia)}`); continue; }
      const r = await emitirNfWegrow(db, { empresaId: c.empresa_id, competencia, paymentId: pg?.id || null, origem: 'fim_mes' });
      if (!r.ok) { resultado.erros.push(`${nome}: ${r.erro}`); continue; }
      if (!r.jaExistia) resultado.emitidas += r.notas?.length || 1;
      if (r.avisos) resultado.erros.push(...r.avisos.map(a => `${nome}: ${a}`));
    } catch (err: any) {
      resultado.erros.push(`${nome}: ${err.message}`);
    }
  }
  return resultado;
}

const brl = (v: number) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dataBR = (d: string) => String(d || '').split('-').reverse().join('/');
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]!));

async function enviarFechamentoMes(db: SupabaseClient, empresaId: string, competencia: string) {
  const { data: notas } = await db.from('wegrow_notas_fiscais').select('*')
    .eq('empresa_id', empresaId).eq('competencia', competencia).eq('origem', 'fim_mes')
    .not('status', 'in', `(${STATUS_FINAIS_RUINS.join(',')})`).order('tomador');
  if (!notas?.length || notas.every(n => n.email_enviado_em)) return;
  // Espera todas as notas do cliente ficarem prontas (Demais FM = uma por emissora)
  if (notas.some(n => n.status !== 'AUTHORIZED' || !n.pdf_url)) return;
  // Usa o e-mail que estiver no cadastro (aba Faturamento) na hora de enviar: trocar depois de emitir já vale.
  const { data: cad } = await db.from('clientes_wegrow').select('email_financeiro, contrato_signer_email').eq('empresa_id', empresaId).maybeSingle();
  const para = cad?.email_financeiro || cad?.contrato_signer_email || notas[0].email_para;
  if (!para || !process.env.RESEND_API_KEY) return;

  const [{ data: billing }, { data: empresa }] = await Promise.all([
    db.from('clientes_wegrow').select('razao_social, asaas_subscription_id').eq('empresa_id', empresaId).maybeSingle(),
    db.from('empresas').select('nome').eq('id', empresaId).maybeSingle(),
  ]);
  const cliente = billing?.razao_social || empresa?.nome || '';

  // Cobrança do mês: a vinculada à nota ou, nas notas por emissora (sem vínculo), a da assinatura
  let pg: any = null;
  try {
    const pid = notas.find(n => n.asaas_payment_id)?.asaas_payment_id;
    pg = pid ? await asaasWegrow('GET', `/payments/${pid}`)
      : billing?.asaas_subscription_id ? await cobrancaDaCompetencia(billing.asaas_subscription_id, competencia) : null;
  } catch (err) { console.error('[nfWegrow] fechamento: cobrança', err); }
  const pago = !!pg && PAGOS.includes(pg.status);
  let pixCopiaCola = '';
  if (pg?.id && !pago) {
    try { pixCopiaCola = (await asaasWegrow('GET', `/payments/${pg.id}/pixQrCode`)).payload || ''; }
    catch (err) { console.error('[nfWegrow] fechamento: pix', err); }
  }

  // Cobrança por emissora: cada nota tem o próprio Pix (asaas_payment_id diferente em cada uma)
  const idsPg = notas.map(n => n.asaas_payment_id).filter(Boolean);
  const pixPorNota = notas.length > 1 && idsPg.length === notas.length && new Set(idsPg).size === notas.length;
  const pgNota = new Map<string, { pg: any; copiaCola: string }>();
  if (pixPorNota) {
    for (const id of idsPg) {
      try {
        const pgN = await asaasWegrow('GET', `/payments/${id}`);
        let copiaCola = '';
        if (!PAGOS.includes(pgN.status)) {
          try { copiaCola = (await asaasWegrow('GET', `/payments/${id}/pixQrCode`)).payload || ''; } catch { /* só o link */ }
        }
        pgNota.set(id, { pg: pgN, copiaCola });
      } catch (err) { console.error('[nfWegrow] fechamento: pix da nota', err); }
    }
    pg = null; // sem o bloco de pagamento único
  }
  const todasPagas = pixPorNota && [...pgNota.values()].length === notas.length && [...pgNota.values()].every(x => PAGOS.includes(x.pg.status));

  const comp = competenciaLegivel(competencia);
  const rotulo = 'margin:0 0 4px;font-size:10px;font-weight:900;color:#475569;text-transform:uppercase;letter-spacing:1px';
  const pixNota = (n: any) => {
    const x = n.asaas_payment_id ? pgNota.get(n.asaas_payment_id) : null;
    if (!x) return '';
    if (PAGOS.includes(x.pg.status)) return `<p style="margin:8px 0 0;font-size:12px;color:#22c55e;font-weight:700">Pago ✓</p>`;
    return `<p style="margin:10px 0 6px;font-size:12px;color:#e2e8f0">Pix desta emissora: <strong>${brl(x.pg.value)}</strong> · vence ${dataBR(x.pg.dueDate)}</p>
      ${x.pg.invoiceUrl ? `<a href="${esc(x.pg.invoiceUrl)}" style="display:inline-block;background:#22c55e;color:#0f172a;font-weight:900;font-size:12px;text-transform:uppercase;padding:10px 18px;border-radius:8px;text-decoration:none">Pagar com Pix</a>` : ''}
      ${x.copiaCola ? `<p style="margin:8px 0 0;padding:8px;background:#0f172a;border:1px solid #1e293b;border-radius:6px;font-family:monospace;font-size:10px;color:#cbd5e1;word-break:break-all">${esc(x.copiaCola)}</p>` : ''}`;
  };
  const linhasNotas = notas.map(n => {
    const [emissora, razao] = String(n.tomador || '').split(' · ');
    const quem = razao ? `${esc(emissora)} — ${esc(razao)}` : esc(cliente);
    return `<tr><td style="padding:12px 20px;border-bottom:1px solid #1e293b">
      <p style="margin:0;font-size:13px;color:#fff;font-weight:700">NFS-e nº ${esc(n.numero || '—')} · ${brl(n.valor)}</p>
      <p style="margin:2px 0 6px;font-size:12px;color:#94a3b8">${quem}</p>
      <a href="${esc(n.pdf_url)}" style="font-size:12px;color:#22c55e;font-weight:700">Baixar PDF</a>${n.xml_url ? ` &nbsp;·&nbsp; <a href="${esc(n.xml_url)}" style="font-size:12px;color:#94a3b8">XML</a>` : ''}
      ${pixNota(n)}
    </td></tr>`;
  }).join('');

  const blocoPix = pg && !pago ? `
        <p style="margin:28px 0 10px;font-size:16px;font-weight:900;color:#fff">Pagamento</p>
        <table width="100%" cellpadding="0" cellspacing="0" style="background:#0b1120;border-radius:12px;border:1px solid #1e293b;margin-bottom:16px">
          <tr><td style="padding:14px 20px;border-bottom:1px solid #1e293b"><p style="${rotulo}">Valor</p>
            <p style="margin:0;font-size:20px;font-weight:900;color:#22c55e">${brl(pg.value)}</p></td></tr>
          <tr><td style="padding:14px 20px"><p style="${rotulo}">Vencimento</p>
            <p style="margin:0;font-size:15px;font-weight:700;color:#fff">${dataBR(pg.dueDate)}</p></td></tr>
        </table>
        ${pg.invoiceUrl ? `<a href="${esc(pg.invoiceUrl)}" style="display:inline-block;background:#22c55e;color:#0f172a;font-weight:900;font-size:13px;text-transform:uppercase;letter-spacing:1px;padding:14px 28px;border-radius:10px;text-decoration:none">Pagar com Pix</a>` : ''}
        ${pixCopiaCola ? `<p style="margin:20px 0 6px;font-size:12px;color:#94a3b8">Ou copie o código Pix (copia e cola):</p>
        <p style="margin:0;padding:12px;background:#0b1120;border:1px solid #1e293b;border-radius:8px;font-family:monospace;font-size:11px;color:#e2e8f0;word-break:break-all">${esc(pixCopiaCola)}</p>` : ''}` : '';

  try {
    const { Resend } = await import('resend');
    const resend = new Resend(process.env.RESEND_API_KEY);
    await resend.emails.send({
      from: process.env.RESEND_FROM_EMAIL || 'WeGrow <onboarding@resend.dev>',
      to: listaEmails(para),
      ...(await comCopia(para)),
      subject: `WeGrow — nota fiscal e Pix da mensalidade ${comp}`,
      html: `<!DOCTYPE html><html lang="pt-br"><head><meta charset="UTF-8"></head>
<body style="margin:0;padding:0;background:#0b1120;font-family:Arial,sans-serif">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#0b1120;padding:40px 20px"><tr><td align="center">
    <table width="520" cellpadding="0" cellspacing="0" style="background:#0f172a;border-radius:16px;overflow:hidden;border:1px solid #1e293b;max-width:100%">
      <tr><td style="background:#22c55e;padding:24px 32px">
        <span style="font-size:22px;font-weight:900;font-style:italic;color:#0f172a;letter-spacing:-1px">WEGROW</span>
      </td></tr>
      <tr><td style="padding:32px">
        <p style="margin:0 0 8px;font-size:20px;font-weight:900;color:#fff">Mensalidade de ${comp}</p>
        <p style="margin:0 0 24px;font-size:14px;color:#94a3b8;line-height:1.6">
          Olá! Seguem ${notas.length > 1 ? 'as notas fiscais' : 'a nota fiscal'} da mensalidade WeGrow de <strong style="color:#fff">${esc(cliente)}</strong>${(pixPorNota ? todasPagas : pago) ? '. O pagamento já foi recebido, obrigado!' : pixPorNota ? ', cada uma com o Pix da sua emissora.' : ' e os dados para pagamento.'}
        </p>
        <table width="100%" cellpadding="0" cellspacing="0" style="background:#0b1120;border-radius:12px;border:1px solid #1e293b">${linhasNotas}</table>
        ${blocoPix}
      </td></tr>
      <tr><td style="padding:16px 32px;border-top:1px solid #1e293b">
        <p style="margin:0;font-size:10px;color:#334155;text-align:center">WeGrow · Willian da Silva Anadao Tecnologia da Informação LTDA</p>
      </td></tr>
    </table>
  </td></tr></table>
</body></html>`,
    });
    await db.from('wegrow_notas_fiscais').update({ email_enviado_em: new Date().toISOString(), email_para: para }).in('id', notas.map(n => n.id));
    console.log(`[nfWegrow] fechamento enviado empresa=${empresaId} competencia=${competencia} notas=${notas.length}`);
  } catch (err) {
    console.error('[nfWegrow] falha ao enviar fechamento', err);
  }
}

/**
 * Texto da cobrança do mês para mandar no WhatsApp (botão na tela de Notas fiscais): notas com
 * link do PDF e o Pix — um por emissora quando a cobrança é separada, senão o da mensalidade.
 * O envio é pelo WhatsApp do próprio Willian (wa.me), sem custo de API.
 */
export async function mensagemWhatsappFechamento(db: SupabaseClient, empresaId: string, competencia: string) {
  const [{ data: notas }, { data: billing }, { data: empresa }] = await Promise.all([
    db.from('wegrow_notas_fiscais').select('*').eq('empresa_id', empresaId).eq('competencia', competencia)
      .not('status', 'in', `(${STATUS_FINAIS_RUINS.join(',')})`).order('tomador'),
    db.from('clientes_wegrow').select('razao_social, asaas_subscription_id, whatsapp').eq('empresa_id', empresaId).maybeSingle(),
    db.from('empresas').select('nome').eq('id', empresaId).maybeSingle(),
  ]);
  if (!notas?.length) throw new Error('Nenhuma nota desse cliente nessa competência.');
  const cliente = billing?.razao_social || empresa?.nome || '';
  const comp = competenciaLegivel(competencia);

  const pixDe = async (id: string) => {
    const pg = await asaasWegrow('GET', `/payments/${id}`);
    if (PAGOS.includes(pg.status)) return `   ✅ Pago`;
    return `   💰 ${brl(pg.value)} · vence ${dataBR(pg.dueDate)}\n   Pagar com Pix: ${pg.invoiceUrl}`;
  };
  const idsPg = notas.map(n => n.asaas_payment_id).filter(Boolean);
  const pixPorNota = notas.length > 1 && idsPg.length === notas.length && new Set(idsPg).size === notas.length;

  const linhas: string[] = [];
  for (const n of notas) {
    const [emissora] = String(n.tomador || '').split(' · ');
    linhas.push(`📄 *NFS-e nº ${n.numero || '(em emissão)'}*${n.tomador ? ` — ${emissora}` : ''} · ${brl(n.valor)}${n.pdf_url ? `\n   Nota: ${n.pdf_url}` : ''}`);
    if (pixPorNota) linhas.push(await pixDe(n.asaas_payment_id).catch(() => ''));
  }
  let rodape = '';
  if (!pixPorNota) {
    const pid = notas.find(n => n.asaas_payment_id)?.asaas_payment_id;
    const pg = pid ? await asaasWegrow('GET', `/payments/${pid}`).catch(() => null)
      : billing?.asaas_subscription_id ? await cobrancaDaCompetencia(billing.asaas_subscription_id, competencia).catch(() => null) : null;
    if (pg) rodape = PAGOS.includes(pg.status) ? '\n✅ Pagamento já recebido, obrigado!'
      : `\n💰 *Total: ${brl(pg.value)}* · vence ${dataBR(pg.dueDate)}\nPagar com Pix: ${pg.invoiceUrl}`;
  }
  const texto = [
    `Olá! Segue${notas.length > 1 ? 'm as notas fiscais' : ' a nota fiscal'} da mensalidade WeGrow de *${comp}* — ${cliente}${pixPorNota ? ', com o Pix de cada emissora' : ''}:`,
    '', ...linhas.filter(Boolean), rodape, '', 'Qualquer dúvida, estou à disposição. Obrigado! 🙏',
  ].join('\n');
  return { telefone: String(billing?.whatsapp || '').replace(/\D/g, ''), texto };
}
