import { aalDoToken } from '@/lib/mfa';
import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { segmentoDeTexto } from '@/lib/segmentos';

export const dynamic = 'force-dynamic';

const ADMIN_EMAILS = (process.env.ADMIN_EMAILS || '').split(',').map(e => e.trim()).filter(Boolean);
const CAMPOS_LANCAMENTO = ['tipo', 'categoria', 'descricao', 'valor', 'recorrente', 'data', 'pago', 'observacao', 'empresa_id', 'dia_vencimento', 'encerrado_em'] as const;
const COMPETENCIA = /^\d{4}-\d{2}$/;

function supabaseAdmin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } }
  );
}

async function verificarAdmin(request: Request) {
  const token = request.headers.get('authorization')?.replace('Bearer ', '');
  if (!token) return null;
  const { data: { user } } = await supabaseAdmin().auth.getUser(token);
  if (!user || !ADMIN_EMAILS.includes(user.email || '') || aalDoToken(token) !== 'aal2') return null;
  return user;
}

function soCampos(body: any) {
  const out: Record<string, any> = {};
  for (const c of CAMPOS_LANCAMENTO) if (c in body) out[c] = body[c] === '' ? null : body[c];
  return out;
}

// Estágio da empresa (mesma regra de admin/abas/types.ts → estagioEmpresa)
function estagio(e: any): 'cliente' | 'teste' | 'demo' | 'suspensa' {
  if (e.modulos?.demo) return 'demo';
  if (e.status === 'suspensa') return 'suspensa';
  if (e.status === 'trial') return 'teste';
  return 'cliente';
}

// GET — tudo que a tela do Financeiro precisa numa ida só:
// lançamentos, baixas mensais dos fixos, metas, pagamentos do Asaas (13 meses pra trás e
// 12 pra frente) e a carteira de clientes com mensalidade.
export async function GET(request: Request) {
  if (!await verificarAdmin(request))
    return NextResponse.json({ erro: 'Acesso negado.' }, { status: 403 });

  const db = supabaseAdmin();
  const hoje = new Date();
  const comp = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  const desde = comp(new Date(hoje.getFullYear(), hoje.getMonth() - 13, 1));
  const ate = comp(new Date(hoje.getFullYear(), hoje.getMonth() + 12, 1));

  const [lanc, baixas, metas, pags, billing, empresas, prospects] = await Promise.all([
    db.from('wegrow_financeiro_lancamentos').select('*').order('data', { ascending: false }),
    db.from('wegrow_financeiro_baixas').select('*').gte('competencia', desde),
    db.from('wegrow_financeiro_metas').select('*').order('competencia', { ascending: true }),
    db.from('wegrow_pagamentos')
      .select('id, empresa_id, competencia, valor, valor_liquido, vencimento, pago_em, status, invoice_url')
      .gte('competencia', desde).lte('competencia', ate)
      .not('status', 'in', '(DELETED,REFUNDED)'),
    db.from('clientes_wegrow').select('empresa_id, valor_mensal, proximo_vencimento, asaas_subscription_id, forma_pagamento'),
    db.from('empresas').select('id, nome, status, modulos, segmento, cliente_desde'),
    db.from('wegrow_prospects').select('segmento, status'),
  ]);

  if (lanc.error?.code === '42P01') return NextResponse.json({ semTabela: true, itens: [] });
  if (lanc.error) return NextResponse.json({ erro: lanc.error.message }, { status: 500 });
  // Migração v2 ainda não rodada: a tela avisa em vez de quebrar.
  const semV2 = baixas.error?.code === '42P01' || metas.error?.code === '42P01';

  const empPorId = new Map((empresas.data || []).map((e: any) => [e.id, e]));
  const clientes = (billing.data || [])
    .filter((b: any) => (b.valor_mensal ?? 0) > 0 && empPorId.has(b.empresa_id))
    .map((b: any) => {
      const e: any = empPorId.get(b.empresa_id);
      return {
        empresa_id: b.empresa_id,
        nome: e.nome,
        estagio: estagio(e),
        valor_mensal: Number(b.valor_mensal) || 0,
        dia_vencimento: b.proximo_vencimento ? Number(String(b.proximo_vencimento).slice(8, 10)) : null,
        asaas: !!b.asaas_subscription_id,
      };
    })
    .sort((a: any, b: any) => a.nome.localeCompare(b.nome));

  // Fechamentos: empresas que viraram cliente (cliente_desde), com segmento e mensalidade —
  // base das metas comerciais "x clientes novos por segmento".
  const mensal = new Map((billing.data || []).map((b: any) => [b.empresa_id, Number(b.valor_mensal) || 0]));
  const fechamentos = (empresas.data || [])
    .filter((e: any) => e.cliente_desde && estagio(e) !== 'demo')
    .map((e: any) => ({
      empresa_id: e.id, nome: e.nome, segmento: e.segmento || null, cliente_desde: String(e.cliente_desde).slice(0, 10),
      valor_mensal: mensal.get(e.id) || 0, estagio: estagio(e),
    }));
  // Funil da Prospecção por segmento (quem ainda não é cliente)
  const funil: Record<string, number> = {};
  for (const p of prospects.data || []) {
    if (p.status === 'cliente' || p.status === 'descartado' || p.status === 'perdido') continue;
    const seg = segmentoDeTexto(p.segmento) || 'sem';
    funil[seg] = (funil[seg] || 0) + 1;
  }

  return NextResponse.json({
    semTabela: false,
    fechamentos,
    funil,
    semV2,
    itens: lanc.data || [],
    baixas: baixas.data || [],
    metas: metas.data || [],
    pagamentos: pags.data || [],
    clientes,
  });
}

// POST — cria lançamento (padrão) ou executa uma ação:
//   { acao: 'baixa', lancamento_id, competencia, valor, pago_em? }  → marca fixo como pago no mês
//   { acao: 'meta', competencia, chave, valor }                    → grava meta (valor null apaga)
export async function POST(request: Request) {
  if (!await verificarAdmin(request))
    return NextResponse.json({ erro: 'Acesso negado.' }, { status: 403 });

  let body: any;
  try { body = await request.json(); } catch { return NextResponse.json({ erro: 'Corpo inválido.' }, { status: 400 }); }
  const db = supabaseAdmin();

  if (body.acao === 'baixa') {
    if (!body.lancamento_id || !COMPETENCIA.test(body.competencia || ''))
      return NextResponse.json({ erro: 'Lançamento e competência são obrigatórios.' }, { status: 422 });
    const { data, error } = await db.from('wegrow_financeiro_baixas')
      .upsert({
        lancamento_id: body.lancamento_id,
        competencia: body.competencia,
        valor: Number(body.valor) || 0,
        pago_em: body.pago_em || new Date().toISOString().substring(0, 10),
      }, { onConflict: 'lancamento_id,competencia' })
      .select().single();
    if (error) return NextResponse.json({ erro: error.message }, { status: 500 });
    return NextResponse.json(data, { status: 201 });
  }

  if (body.acao === 'meta') {
    if (!body.chave || !COMPETENCIA.test(body.competencia || ''))
      return NextResponse.json({ erro: 'Chave e competência são obrigatórias.' }, { status: 422 });
    if (body.valor == null || body.valor === '') {
      const { error } = await db.from('wegrow_financeiro_metas').delete().eq('competencia', body.competencia).eq('chave', body.chave);
      if (error) return NextResponse.json({ erro: error.message }, { status: 500 });
      return NextResponse.json({ ok: true });
    }
    const { data, error } = await db.from('wegrow_financeiro_metas')
      .upsert({ competencia: body.competencia, chave: body.chave, valor: Number(body.valor) || 0, updated_at: new Date().toISOString() },
        { onConflict: 'competencia,chave' })
      .select().single();
    if (error) return NextResponse.json({ erro: error.message }, { status: 500 });
    return NextResponse.json(data, { status: 201 });
  }

  if (!body.descricao || !body.tipo || body.valor == null)
    return NextResponse.json({ erro: 'Descrição, tipo e valor são obrigatórios.' }, { status: 422 });

  const { data, error } = await db
    .from('wegrow_financeiro_lancamentos')
    .insert([{
      categoria: 'outro',
      recorrente: false,
      pago: true,
      data: new Date().toISOString().substring(0, 10),
      ...soCampos(body),
    }])
    .select()
    .single();

  if (error) return NextResponse.json({ erro: error.message }, { status: 500 });
  return NextResponse.json(data, { status: 201 });
}

// PATCH — atualiza campos de um lançamento existente (só os campos conhecidos)
export async function PATCH(request: Request) {
  if (!await verificarAdmin(request))
    return NextResponse.json({ erro: 'Acesso negado.' }, { status: 403 });

  let body: any;
  try { body = await request.json(); } catch { return NextResponse.json({ erro: 'Corpo inválido.' }, { status: 400 }); }

  if (!body.id) return NextResponse.json({ erro: 'ID obrigatório.' }, { status: 422 });

  const { data, error } = await supabaseAdmin()
    .from('wegrow_financeiro_lancamentos')
    .update({ ...soCampos(body), updated_at: new Date().toISOString() })
    .eq('id', body.id)
    .select()
    .single();

  if (error) return NextResponse.json({ erro: error.message }, { status: 500 });
  return NextResponse.json(data);
}

// DELETE — remove um lançamento (?id=) ou desfaz a baixa de um fixo num mês (?baixa=)
export async function DELETE(request: Request) {
  if (!await verificarAdmin(request))
    return NextResponse.json({ erro: 'Acesso negado.' }, { status: 403 });

  const url = new URL(request.url);
  const baixa = url.searchParams.get('baixa');
  const id = url.searchParams.get('id');
  const db = supabaseAdmin();

  if (baixa) {
    const { error } = await db.from('wegrow_financeiro_baixas').delete().eq('id', baixa);
    if (error) return NextResponse.json({ erro: error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
  }
  if (!id) return NextResponse.json({ erro: 'ID obrigatório.' }, { status: 422 });

  const { error } = await db.from('wegrow_financeiro_lancamentos').delete().eq('id', id);
  if (error) return NextResponse.json({ erro: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
