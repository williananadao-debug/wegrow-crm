import { NextResponse } from 'next/server';
import { usuarioDaRequisicao } from '@/lib/usuarioApi';
import { createClient } from '@supabase/supabase-js';
import { gerarContratoBuffer } from '@/lib/contract-radio-pdf';

export const dynamic = 'force-dynamic';

function db() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } }
  );
}

const DOCUSEAL_URL = (process.env.DOCUSEAL_URL || '').replace(/\/$/, '');
const DOCUSEAL_TOKEN = process.env.DOCUSEAL_TOKEN || '';
// Para Docuseal Cloud: DOCUSEAL_SIGN_BASE_URL=https://docuseal.com (API fica em api.docuseal.com)
// Para self-hosted: deixar em branco (usa o mesmo DOCUSEAL_URL)
const DOCUSEAL_SIGN_BASE = (process.env.DOCUSEAL_SIGN_BASE_URL || DOCUSEAL_URL).replace(/\/$/, '');

export async function POST(req: Request) {
  try {
    let body: any;
    try { body = await req.json(); } catch { return NextResponse.json({ erro: 'Corpo inválido.' }, { status: 400 }); }

    const usuario = await usuarioDaRequisicao(req);
    if (!usuario) return NextResponse.json({ erro: 'Faça login novamente.' }, { status: 401 });
    body = { ...(body || {}), empresa_id: usuario.empresa_id }; // empresa vem do perfil, não do corpo
    const { empresa_id, deal, signers, consultor } = body;
    if (!empresa_id || !deal || !signers?.length) {
      return NextResponse.json({ erro: 'Campos obrigatórios: empresa_id, deal, signers.' }, { status: 422 });
    }
    if (!consultor?.nome || !consultor?.email) {
      return NextResponse.json({ erro: 'Consultor da rádio (nome/e-mail) é obrigatório — ele assina primeiro que o cliente.' }, { status: 422 });
    }

    if (!DOCUSEAL_URL || !DOCUSEAL_TOKEN) {
      return NextResponse.json({ erro: 'Docuseal não configurado no servidor. Defina DOCUSEAL_URL e DOCUSEAL_TOKEN.' }, { status: 500 });
    }


    const supabase = db();

    const [{ data: empresa, error: empErr }, { data: unidades }] = await Promise.all([
      supabase.from('empresas').select('modulos').eq('id', empresa_id).single(),
      // '*' e não a lista de colunas: logo_url/cor só existem depois da migration 20261104150000
      supabase.from('unidades').select('*').eq('empresa_id', empresa_id),
    ]);

    if (empErr) return NextResponse.json({ erro: 'Erro ao buscar empresa: ' + empErr!.message }, { status: 500 });
    if (!empresa?.modulos?.assinatura) {
      return NextResponse.json({ erro: 'Add-on de Assinatura Digital não habilitado para esta empresa.' }, { status: 403 });
    }

    const unidadeMatch = unidades?.find((u: any) => u.nome === deal.unidade) || unidades?.[0];
    const emissora = {
      razao: unidadeMatch?.razao_social || '',
      cnpj: unidadeMatch?.cnpj || '',
      endereco: unidadeMatch?.endereco || '',
      nome: unidadeMatch?.nome || '',
      cidade: unidadeMatch?.cidade || '',
      estado: unidadeMatch?.estado || '',
    };

    // Logo da unidade para o topo do contrato (só PNG/JPG, que é o que o pdfkit lê)
    let emissoraLogo: Buffer | null = null;
    if (unidadeMatch?.logo_url) {
      try {
        const r = await fetch(unidadeMatch.logo_url, { signal: AbortSignal.timeout(8000) });
        const b = r.ok ? Buffer.from(await r.arrayBuffer()) : null;
        const png = b && b[0] === 0x89 && b[1] === 0x50, jpg = b && b[0] === 0xff && b[1] === 0xd8;
        if (png || jpg) emissoraLogo = b;
      } catch (err) { console.warn('[docuseal] logo da unidade', err); }
    }

    // Gera PDF do contrato
    let pdfBuffer: Buffer;
    let sigPage: number;
    let sigYFrac: number;
    try {
      const resultado = await gerarContratoBuffer({
        protocolo: String(deal.id || '').padStart(6, '0'),
        emissora_razao: emissora.razao,
        emissora_cnpj: emissora.cnpj,
        emissora_endereco: emissora.endereco,
        emissora_nome: emissora.nome,
        emissora_cidade: emissora.cidade,
        emissora_estado: emissora.estado,
        emissora_logo: emissoraLogo,
        emissora_cor: unidadeMatch?.cor || null,
        cliente: deal.empresa || signers[0]?.name || '',
        cliente_razao_social: deal.razao_social || '',
        cliente_nome_fantasia: deal.nome_fantasia || '',
        cnpj: deal.cnpj || '',
        endereco: deal.endereco || '',
        inscricao_estadual: deal.inscricao_estadual || '',
        telefone: deal.telefone || '',
        cidade: deal.cidade || '',
        contrato_inicio: deal.contrato_inicio || '',
        contrato_fim: deal.contrato_fim || '',
        itens: deal.itens || [],
        desconto: deal.desconto || 0,
        valor_total: deal.valor_total || 0,
        parcelas: deal.parcelas || '',
        vencimento: deal.vencimento || '',
        vencimentos_datas: Array.isArray(deal.vencimentos_datas) ? deal.vencimentos_datas : undefined,
        forma_pagamento: deal.forma_pagamento || undefined,
        valor_entrada: Number(deal.valor_entrada) > 0 ? Number(deal.valor_entrada) : undefined,
        forma_pagamento_entrada: deal.forma_pagamento_entrada || undefined,
        parcelas_detalhe: Array.isArray(deal.parcelas_detalhe) && deal.parcelas_detalhe.length > 0 ? deal.parcelas_detalhe : undefined,
        observacao: deal.observacao || '',
      });
      pdfBuffer = resultado.buffer;
      sigPage = resultado.sigPage;
      sigYFrac = resultado.sigYFrac;
    } catch (err: any) {
      console.error('[docuseal/pdf]', err);
      return NextResponse.json({ erro: 'Erro ao gerar PDF: ' + err.message }, { status: 500 });
    }

    // 1. Cria template no Docuseal com o PDF gerado
    const templateRes = await fetch(`${DOCUSEAL_URL}/templates/pdf`, {
      method: 'POST',
      headers: { 'X-Auth-Token': DOCUSEAL_TOKEN, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: `Contrato — ${deal.empresa || 'Cliente'} (#${String(deal.id).padStart(4, '0')})`,
        documents: [{
          name: 'contrato.pdf',
          file: pdfBuffer.toString('base64'),
          fields: [{
            name: 'Assinatura Consultor',
            role: 'Consultor',
            type: 'signature',
            required: true,
            // y/page vêm do PDF gerado (posição real do bloco "Assinaturas"), não de um
            // valor fixo — o contrato tem tamanho variável (itens, observação) e um y fixo
            // fazia o campo de assinatura cair em cima dos dados em contratos mais longos/curtos.
            areas: [{ x: 0.62, y: sigYFrac, w: 0.30, h: 0.08, page: sigPage }],
          }, {
            name: 'Assinatura Cliente',
            role: 'Cliente',
            type: 'signature',
            required: true,
            areas: [{ x: 0.08, y: sigYFrac, w: 0.30, h: 0.08, page: sigPage }],
          }],
        }],
      }),
    });

    if (!templateRes.ok) {
      const txt = await templateRes.text();
      console.error('[docuseal/template]', templateRes.status, txt.slice(0, 300));
      return NextResponse.json({ erro: 'Erro ao criar template no Docuseal: ' + txt.slice(0, 200) }, { status: 502 });
    }

    const template = await templateRes.json();
    const templateId = template.id;

    // 2. Cria submissão (envio para assinatura)
    const submissionRes = await fetch(`${DOCUSEAL_URL}/submissions`, {
      method: 'POST',
      headers: { 'X-Auth-Token': DOCUSEAL_TOKEN, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        template_id: templateId,
        send_email: true, // Docuseal envia automaticamente por e-mail quando chega a vez de cada signatário (ordem preservada)
        order: 'preserved', // consultor assina primeiro; cliente só recebe o link (e o e-mail) depois
        submitters: [
          {
            name: consultor.nome,
            email: consultor.email,
            role: 'Consultor',
            order: 0,
          },
          ...signers.map((s: any) => ({
            name: s.name,
            email: s.email || `noreply+${Date.now()}@wegrow.com.br`,
            role: 'Cliente',
            order: 1,
            ...(s.phone ? { phone: '+55' + s.phone.replace(/\D/g, '').replace(/^55/, '') } : {}),
          })),
        ],
      }),
    });

    if (!submissionRes.ok) {
      const txt = await submissionRes.text();
      console.error('[docuseal/submission]', submissionRes.status, txt.slice(0, 300));
      return NextResponse.json({ erro: 'Erro ao criar submissão no Docuseal: ' + txt.slice(0, 200) }, { status: 502 });
    }

    const submitters: any[] = await submissionRes.json();
    const consultorSubmitter = submitters.find((s: any) => s.role === 'Consultor') || submitters[0];
    const clienteSubmitter = submitters.find((s: any) => s.role === 'Cliente') || submitters[1];

    return NextResponse.json({
      ok: true,
      submission_id: String(consultorSubmitter.submission_id),
      // consultor precisa assinar primeiro; o link do cliente só é utilizável no Docuseal depois disso
      consultor_sign_url: `${DOCUSEAL_SIGN_BASE}/s/${consultorSubmitter.slug}`,
      sign_url: clienteSubmitter ? `${DOCUSEAL_SIGN_BASE}/s/${clienteSubmitter.slug}` : null,
    });

  } catch (err: any) {
    console.error('[docuseal/unhandled]', err);
    return NextResponse.json({ erro: 'Erro interno: ' + (err?.message || String(err)) }, { status: 500 });
  }
}
