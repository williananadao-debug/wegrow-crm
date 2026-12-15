import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { confirmarPagamentoCobranca } from '@/lib/financeiro-pagamento';
import { asaas, STATUS_ASAAS_PAGOS } from '@/lib/asaas';

export const dynamic = 'force-dynamic';

// Webhook de confirmação de pagamento da Asaas (configurado em cada conta Asaas própria de
// cada empresa, apontando pra cá) — quando um boleto/Pix gerado pela tela de venda
// (leads.cobrancas_manuais, ver /api/financeiro/cobranca) é pago, marca a cobrança e o
// lançamento financeiro correspondentes como pagos (confirmarPagamentoCobranca — mesma lógica
// usada pela verificação manual, "Verificar status", pro caso desse webhook nunca chegar).
export async function POST(request: Request) {
    let body: any;
    try { body = await request.json(); } catch { return NextResponse.json({ ok: false }, { status: 400 }); }

    const { event, payment } = body;

    if (!['PAYMENT_RECEIVED', 'PAYMENT_CONFIRMED'].includes(event)) {
        return NextResponse.json({ ok: true, skipped: true });
    }

    const leadId = payment?.externalReference;
    const asaasPaymentId = payment?.id;
    if (!leadId || !asaasPaymentId) return NextResponse.json({ ok: true, skipped: true });

    const supabaseAdmin = createClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.SUPABASE_SERVICE_ROLE_KEY!,
        { auth: { persistSession: false } }
    );

    // Segurança: o corpo do webhook não é confiável (qualquer um pode chamar esta URL).
    // Confirma na própria Asaas, com a chave da empresa dona da venda, que o pagamento
    // existe, está pago e pertence a esta venda — só então dá baixa.
    const { data: lead } = await supabaseAdmin.from('leads').select('id, empresa_id').eq('id', leadId).maybeSingle();
    if (!lead) return NextResponse.json({ ok: true, skipped: true });
    const { data: integracao } = await supabaseAdmin.from('financeiro_integracoes')
        .select('asaas_api_key, ambiente').eq('empresa_id', lead.empresa_id).maybeSingle();
    if (!integracao?.asaas_api_key) return NextResponse.json({ ok: true, skipped: true });

    let pagamento: any;
    try {
        pagamento = await asaas(integracao.asaas_api_key, integracao.ambiente, 'GET', `/payments/${encodeURIComponent(String(asaasPaymentId))}`);
    } catch (err: any) {
        console.error('[financeiro/webhook] consulta Asaas falhou', err?.message);
        return NextResponse.json({ ok: false }, { status: 502 }); // Asaas reenvia depois
    }
    if (!pagamento || String(pagamento.externalReference) !== String(leadId) || !STATUS_ASAAS_PAGOS.includes(pagamento.status)) {
        console.warn(`[financeiro/webhook] ignorado: pagamento ${asaasPaymentId} não confere com a Asaas (lead ${leadId}).`);
        return NextResponse.json({ ok: true, skipped: true });
    }

    const dataPagamento = pagamento.paymentDate || pagamento.confirmedDate || new Date().toISOString().substring(0, 10);

    // Mantido por compatibilidade — algum relatório antigo pode ler esse campo direto do lead.
    await supabaseAdmin.from('leads').update({ data_pagamento: dataPagamento }).eq('id', leadId);

    const resultado = await confirmarPagamentoCobranca(supabaseAdmin, leadId, asaasPaymentId, dataPagamento);
    if (!resultado.ok) {
        console.error('[financeiro/webhook]', resultado.erro);
        return NextResponse.json({ ok: false }, { status: 404 });
    }

    console.log(`[financeiro/webhook] Lead ${leadId}, cobrança ${asaasPaymentId} confirmada (${event}).`);
    return NextResponse.json({ ok: true });
}
