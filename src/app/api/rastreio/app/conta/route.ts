import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/acessoEmpresa';
import { COOKIE_APP, obterSessaoApp } from '@/lib/rastreioApp';
import { linkArquivoContrato } from '@/lib/rastreioContrato';
import { salvarAssinatura, integracaoAsaas } from '@/lib/rastreioCobranca';
import { asaas } from '@/lib/asaas';

export const dynamic = 'force-dynamic';

// App do cliente → "Minha conta": faturas (2ª via, pagar com cartão/Pix/boleto, NF) e contrato.
// Só o titular vê; acessos extras (motorista, funcionário) não enxergam o financeiro.
export async function GET(req: NextRequest) {
  const db = supabaseAdmin();
  const s = await obterSessaoApp(db, req.cookies.get(COOKIE_APP)?.value);
  if (!s) return NextResponse.json({ error: 'sem_sessao' }, { status: 401 });
  if (s.nome) return NextResponse.json({ error: 'Só o titular da conta vê o financeiro.' }, { status: 403 });

  const [{ data: cli }, { data: cobrancas }, { data: contratos }] = await Promise.all([
    db.from('rastreio_clientes').select('nome, mensalidade, dia_vencimento, forma_pagamento, assinatura_status').eq('id', s.clienteId).maybeSingle(),
    db.from('rastreio_cobrancas').select('id, descricao, valor, vencimento, pago_em, status, forma, invoice_url, nf_url, asaas_assinatura_id')
      .eq('cliente_id', s.clienteId).neq('status', 'DELETED').order('vencimento', { ascending: false }).limit(24),
    db.from('rastreio_contratos').select('id, status, link_cliente, created_at, assinado_em, arquivos')
      .eq('cliente_id', s.clienteId).neq('status', 'cancelado').order('created_at', { ascending: false }).limit(1),
  ]);

  const ct = contratos?.[0] as { id: number; status: string; link_cliente: string | null; created_at: string; assinado_em: string | null; arquivos: { nome: string; path: string }[] | null } | undefined;
  let contrato: { status: string; assinarUrl: string | null; pdfUrl: string | null; data: string } | null = null;
  if (ct) {
    const arq = ct.arquivos?.find(a => a.nome === 'contrato_assinado.pdf');
    contrato = {
      status: ct.status,
      assinarUrl: ct.status === 'enviado' ? ct.link_cliente : null,
      pdfUrl: ct.status === 'assinado' && arq ? await linkArquivoContrato(db, arq.path) : null,
      data: ct.assinado_em || ct.created_at,
    };
  }
  // Cartão automático: mostra o final do cartão usado e a próxima cobrança (direto do Asaas).
  let cartao: { final: string | null; proxima: string | null } | null = null;
  if (cli?.forma_pagamento === 'CREDIT_CARD' && cli.assinatura_status === 'ativa') {
    try {
      const { data: c2 } = await db.from('rastreio_clientes').select('asaas_assinatura_id').eq('id', s.clienteId).maybeSingle();
      const ig = await integracaoAsaas(db, s.empresaId);
      if (ig && c2?.asaas_assinatura_id) {
        const [sub, pags] = await Promise.all([
          asaas(ig.key, ig.amb, 'GET', `/subscriptions/${c2.asaas_assinatura_id}`),
          asaas(ig.key, ig.amb, 'GET', `/subscriptions/${c2.asaas_assinatura_id}/payments?limit=20`),
        ]);
        const comCartao = (pags?.data || []).find((p: { creditCard?: { creditCardNumber?: string } }) => p.creditCard?.creditCardNumber);
        cartao = { final: comCartao?.creditCard?.creditCardNumber || sub?.creditCard?.creditCardNumber || null, proxima: sub?.nextDueDate || null };
      }
    } catch { /* sem detalhe do cartão */ }
  }
  return NextResponse.json({
    cartao,
    plano: cli ? { mensalidade: Number(cli.mensalidade || 0), dia: cli.dia_vencimento || 10, forma: cli.forma_pagamento, automatica: cli.assinatura_status === 'ativa' } : null,
    cobrancas: (cobrancas || []).map(c => ({ ...c, tipo: c.asaas_assinatura_id ? 'Mensalidade' : (c.descricao || 'Cobrança') })),
    contrato,
  });
}

// POST { acao: 'cartao' }  → mensalidade passa a ser cobrada sozinha no cartão de crédito. O cliente
//                            digita o cartão uma vez, na página segura do Asaas (fatura em aberto);
//                            dali em diante o Asaas cobra todo mês no mesmo cartão.
//      { acao: 'escolher' } → volta para "o cliente escolhe" (Pix, boleto ou cartão a cada mês).
export async function POST(req: NextRequest) {
  const db = supabaseAdmin();
  const s = await obterSessaoApp(db, req.cookies.get(COOKIE_APP)?.value);
  if (!s) return NextResponse.json({ error: 'sem_sessao' }, { status: 401 });
  if (s.nome) return NextResponse.json({ error: 'Só o titular da conta muda a forma de pagamento.' }, { status: 403 });
  const { acao } = await req.json().catch(() => ({}));
  if (acao !== 'cartao' && acao !== 'escolher') return NextResponse.json({ error: 'Ação inválida.' }, { status: 400 });
  const { data: cli } = await db.from('rastreio_clientes').select('assinatura_status').eq('id', s.clienteId).maybeSingle();
  if (cli?.assinatura_status !== 'ativa') return NextResponse.json({ error: 'Sua mensalidade ainda não foi ativada. Fale com a sua central de rastreamento.' }, { status: 409 });
  try {
    await salvarAssinatura(db, s.empresaId, s.clienteId, { forma: acao === 'cartao' ? 'CREDIT_CARD' : 'UNDEFINED' });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message.replace(/^Asaas[^:]*:\s*/, '') }, { status: 422 });
  }
  const { data: aberta } = await db.from('rastreio_cobrancas').select('invoice_url, vencimento')
    .eq('cliente_id', s.clienteId).in('status', ['PENDING', 'OVERDUE']).not('asaas_assinatura_id', 'is', null)
    .order('vencimento').limit(1).maybeSingle();
  return NextResponse.json({ ok: true, pagarUrl: aberta?.invoice_url || null });
}
