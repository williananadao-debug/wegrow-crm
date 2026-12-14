import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/acessoEmpresa';
import {
  calcularPrazos, salvarAnexos, assinarAnexos, enviarEmail, emailsSuporte, emailsDoParceiro,
  linkSuporte, linkParceiro, TIPO_LABEL, type TipoChamado,
} from '@/lib/chamados';

export const dynamic = 'force-dynamic';

// Chamados do lado do CLIENTE: só os da própria empresa, sem notas internas.
async function quemPede(request: Request) {
  const db = supabaseAdmin();
  const token = request.headers.get('authorization')?.replace('Bearer ', '');
  if (!token) return null;
  const { data: { user } } = await db.auth.getUser(token);
  if (!user) return null;
  const { data: perfil } = await db.from('profiles').select('id, nome, email, empresa_id').eq('id', user.id).maybeSingle();
  if (!perfil?.empresa_id) return null;
  return { db, user, perfil: { ...perfil, email: perfil.email || user.email } };
}

const COLUNAS = 'id, assunto, tipo, status, prioridade, created_at, updated_at, resolvido_em, fechado_em, nota_satisfacao, nao_lido_cliente, solucao';

export async function GET(request: Request) {
  const q = await quemPede(request);
  if (!q) return NextResponse.json({ erro: 'Não autenticado.' }, { status: 401 });
  const { db, perfil } = q;
  const id = Number(new URL(request.url).searchParams.get('id'));

  if (id) {
    const { data: chamado } = await db.from('chamados').select(COLUNAS).eq('id', id).eq('empresa_id', perfil.empresa_id).maybeSingle();
    if (!chamado) return NextResponse.json({ erro: 'Chamado não encontrado.' }, { status: 404 });
    const { data: msgs } = await db.from('chamado_mensagens')
      .select('id, autor_tipo, autor_nome, texto, anexos, created_at').eq('chamado_id', id).eq('interno', false).order('created_at');
    if (chamado.nao_lido_cliente) await db.from('chamados').update({ nao_lido_cliente: false }).eq('id', id);
    return NextResponse.json({ chamado, mensagens: await assinarAnexos(db, msgs || []) });
  }

  const { data } = await db.from('chamados').select(COLUNAS).eq('empresa_id', perfil.empresa_id)
    .order('updated_at', { ascending: false }).limit(200);
  return NextResponse.json({ chamados: data || [] });
}

export async function POST(request: Request) {
  const q = await quemPede(request);
  if (!q) return NextResponse.json({ erro: 'Não autenticado.' }, { status: 401 });
  const { db, perfil } = q;
  let body: any;
  try { body = await request.json(); } catch { return NextResponse.json({ erro: 'Corpo inválido.' }, { status: 400 }); }

  const assunto = String(body.assunto || '').trim().slice(0, 160);
  const texto = String(body.texto || '').trim().slice(0, 8000);
  const tipo: TipoChamado = ['duvida', 'dados', 'erro', 'melhoria'].includes(body.tipo) ? body.tipo : 'duvida';
  if (!assunto || !texto) return NextResponse.json({ erro: 'Preencha o assunto e a descrição.' }, { status: 422 });

  // Rádio da carteira de um parceiro: o N1 é o parceiro (POP-03, item 3).
  const { data: empresa } = await db.from('empresas').select('nome, parceiro_id').eq('id', perfil.empresa_id).maybeSingle();
  const agora = new Date();
  const prioridade = tipo === 'melhoria' ? 'P4' : 'P3'; // a Operação reclassifica
  const { data: novo, error } = await db.from('chamados').insert({
    empresa_id: perfil.empresa_id,
    parceiro_id: empresa?.parceiro_id || null,
    atendido_por: empresa?.parceiro_id ? 'parceiro' : 'wegrow',
    aberto_por: perfil.id, aberto_por_nome: perfil.nome, aberto_por_email: perfil.email,
    canal: 'sistema', tipo, prioridade, assunto,
    tela: String(body.tela || '').slice(0, 300) || null,
    navegador: String(body.navegador || '').slice(0, 300) || null,
    ...calcularPrazos(prioridade, agora),
  }).select('id').single();
  if (error || !novo) return NextResponse.json({ erro: 'Não foi possível abrir o chamado.' }, { status: 500 });

  const anexos = Array.isArray(body.anexos) ? await salvarAnexos(db, perfil.empresa_id, novo.id, body.anexos) : [];
  await db.from('chamado_mensagens').insert({
    chamado_id: novo.id, autor_tipo: 'cliente', autor_nome: perfil.nome, autor_email: perfil.email, texto, anexos,
  });

  const resumo = `${empresa?.nome || 'Cliente'} · ${perfil.nome || perfil.email}\n${TIPO_LABEL[tipo]}\n\n${texto.slice(0, 600)}`;
  const assuntoEmail = `Chamado #${novo.id}: ${assunto}`;
  if (empresa?.parceiro_id) await enviarEmail(await emailsDoParceiro(db, empresa.parceiro_id), assuntoEmail, resumo, linkParceiro(novo.id));
  await enviarEmail(emailsSuporte(), assuntoEmail, resumo, linkSuporte(novo.id));

  return NextResponse.json({ id: novo.id });
}

// Cliente responde, avalia (1–5) ou reabre um chamado resolvido.
export async function PATCH(request: Request) {
  const q = await quemPede(request);
  if (!q) return NextResponse.json({ erro: 'Não autenticado.' }, { status: 401 });
  const { db, perfil } = q;
  let body: any;
  try { body = await request.json(); } catch { return NextResponse.json({ erro: 'Corpo inválido.' }, { status: 400 }); }
  const id = Number(body.id);
  const { data: c } = await db.from('chamados').select('id, assunto, status, fechado_em, pausado_em, prazo_solucao, parceiro_id, atendido_por')
    .eq('id', id).eq('empresa_id', perfil.empresa_id).maybeSingle();
  if (!c) return NextResponse.json({ erro: 'Chamado não encontrado.' }, { status: 404 });
  const agora = new Date();

  if (body.acao === 'avaliar') {
    const nota = Number(body.nota);
    if (!(nota >= 1 && nota <= 5)) return NextResponse.json({ erro: 'Nota de 1 a 5.' }, { status: 422 });
    await db.from('chamados').update({ nota_satisfacao: nota, updated_at: agora.toISOString() }).eq('id', id);
    return NextResponse.json({ ok: true });
  }

  if (body.acao === 'responder') {
    const texto = String(body.texto || '').trim().slice(0, 8000);
    if (!texto) return NextResponse.json({ erro: 'Escreva a mensagem.' }, { status: 422 });
    // Fechado há mais de 7 dias não reabre: abre-se um novo.
    if (c.status === 'fechado' && c.fechado_em && agora.getTime() - new Date(c.fechado_em).getTime() > 7 * 86400000)
      return NextResponse.json({ erro: 'Este chamado foi fechado há mais de 7 dias. Abra um novo chamado.' }, { status: 409 });

    const anexos = Array.isArray(body.anexos) ? await salvarAnexos(db, perfil.empresa_id, id, body.anexos) : [];
    await db.from('chamado_mensagens').insert({ chamado_id: id, autor_tipo: 'cliente', autor_nome: perfil.nome, autor_email: perfil.email, texto, anexos });

    const mud: Record<string, unknown> = { nao_lido_suporte: true, updated_at: agora.toISOString() };
    if (c.status === 'aguardando_cliente') {
      mud.status = 'em_atendimento';
      // O prazo de solução ficou parado enquanto esperava o cliente: empurra pelo tempo parado.
      if (c.pausado_em && c.prazo_solucao) mud.prazo_solucao = new Date(new Date(c.prazo_solucao).getTime() + (agora.getTime() - new Date(c.pausado_em).getTime())).toISOString();
      mud.pausado_em = null;
    }
    if (c.status === 'resolvido' || c.status === 'fechado') Object.assign(mud, { status: 'em_atendimento', resolvido_em: null, fechado_em: null });
    await db.from('chamados').update(mud).eq('id', id);

    const aviso = `${perfil.nome || perfil.email} respondeu:\n\n${texto.slice(0, 600)}`;
    if (c.atendido_por === 'parceiro') await enviarEmail(await emailsDoParceiro(db, c.parceiro_id), `Chamado #${id}: nova resposta do cliente`, aviso, linkParceiro(id));
    await enviarEmail(emailsSuporte(), `Chamado #${id}: nova resposta do cliente`, aviso, linkSuporte(id));
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ erro: 'Ação inválida.' }, { status: 422 });
}
