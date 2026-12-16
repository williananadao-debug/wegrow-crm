import { aalDoToken } from '@/lib/mfa';
import { NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { supabaseAdmin } from '@/lib/acessoEmpresa';
import {
  calcularPrazos, salvarAnexos, assinarAnexos, enviarEmail, emailsSuporte, notificarUsuario,
  fecharResolvidosAntigos, linkCliente, linkSuporte, STATUS_LABEL,
  type Prioridade, type StatusChamado, type TipoChamado,
} from '@/lib/chamados';

export const dynamic = 'force-dynamic';

const ADMIN_EMAILS = (process.env.ADMIN_EMAILS || '').split(',').map(e => e.trim()).filter(Boolean);

// Atendimento: a WeGrow (console) vê tudo; o parceiro vê só os chamados das empresas da carteira dele.
type Atendente = { email: string; nome: string; tipo: 'wegrow' | 'parceiro'; parceiroId: string | null };

async function atendente(request: Request, db: SupabaseClient): Promise<Atendente | null> {
  const token = request.headers.get('authorization')?.replace('Bearer ', '');
  if (!token) return null;
  const { data: { user } } = await db.auth.getUser(token);
  if (!user?.email) return null;
  if (ADMIN_EMAILS.includes(user.email) && aalDoToken(token) === 'aal2') return { email: user.email, nome: 'Suporte WeGrow', tipo: 'wegrow', parceiroId: null };
  const { data: v } = await db.from('parceiro_usuarios').select('nome, parceiro:parceiro_id(id, nome, ativo)')
    .eq('email', user.email.toLowerCase()).limit(1).maybeSingle();
  const p = (v as any)?.parceiro;
  if (!p?.ativo) return null;
  return { email: user.email, nome: (v as any)?.nome || `Suporte ${p.nome}`, tipo: 'parceiro', parceiroId: p.id };
}

const escopo = (q: any, a: Atendente) => (a.tipo === 'parceiro' ? q.eq('parceiro_id', a.parceiroId) : q);

export async function GET(request: Request) {
  const db = supabaseAdmin();
  const a = await atendente(request, db);
  if (!a) return NextResponse.json({ erro: 'Acesso restrito ao atendimento.' }, { status: 403 });
  const url = new URL(request.url);
  const id = Number(url.searchParams.get('id'));

  if (id) {
    const { data: chamado } = await escopo(db.from('chamados').select('*, empresa:empresa_id(nome)').eq('id', id), a).maybeSingle();
    if (!chamado) return NextResponse.json({ erro: 'Chamado não encontrado.' }, { status: 404 });
    let mq = db.from('chamado_mensagens').select('*').eq('chamado_id', id).order('created_at');
    // Nota interna da WeGrow não aparece para o parceiro, e vice-versa só a dele + as públicas.
    if (a.tipo === 'parceiro') mq = mq.or('interno.eq.false,autor_tipo.eq.parceiro');
    const { data: msgs } = await mq;
    if (chamado.nao_lido_suporte) await db.from('chamados').update({ nao_lido_suporte: false }).eq('id', id);
    return NextResponse.json({ chamado, mensagens: await assinarAnexos(db, msgs || []), quem: a.tipo });
  }

  await fecharResolvidosAntigos(db);
  const visao = url.searchParams.get('visao') || 'abertos';
  let q = escopo(db.from('chamados').select('id, empresa_id, empresa:empresa_id(nome), assunto, tipo, prioridade, nivel, status, atendido_por, responsavel_email, aberto_por_nome, canal, prazo_resposta, prazo_solucao, primeira_resposta_em, pausado_em, nao_lido_suporte, nota_satisfacao, created_at, updated_at'), a);
  if (visao === 'abertos') q = q.in('status', ['novo', 'em_atendimento', 'aguardando_cliente', 'encaminhado_n2']);
  if (visao === 'n2') q = q.eq('status', 'encaminhado_n2');
  if (visao === 'resolvidos') q = q.in('status', ['resolvido', 'fechado']);
  const { data } = await q.order('created_at', { ascending: false }).limit(500);

  // Indicadores dos últimos 30 dias (POP-03, item 9)
  const desde = new Date(Date.now() - 30 * 86400000).toISOString();
  const { data: mes } = await escopo(db.from('chamados').select('prazo_resposta, primeira_resposta_em, nota_satisfacao, status').gte('created_at', desde), a);
  const respondidos = (mes || []).filter((c: any) => c.primeira_resposta_em);
  const noPrazo = respondidos.filter((c: any) => !c.prazo_resposta || c.primeira_resposta_em <= c.prazo_resposta).length;
  const notas = (mes || []).map((c: any) => c.nota_satisfacao).filter(Boolean) as number[];
  return NextResponse.json({
    chamados: data || [], quem: a.tipo,
    indicadores: {
      abertos30d: (mes || []).length,
      respostaNoPrazoPct: respondidos.length ? Math.round(noPrazo / respondidos.length * 100) : null,
      notaMedia: notas.length ? Math.round(notas.reduce((s, n) => s + n, 0) / notas.length * 10) / 10 : null,
    },
  });
}

// Abrir em nome do cliente (WhatsApp, e-mail ou telefone).
export async function POST(request: Request) {
  const db = supabaseAdmin();
  const a = await atendente(request, db);
  if (!a) return NextResponse.json({ erro: 'Acesso restrito ao atendimento.' }, { status: 403 });
  let body: any;
  try { body = await request.json(); } catch { return NextResponse.json({ erro: 'Corpo inválido.' }, { status: 400 }); }
  const { data: empresa } = await db.from('empresas').select('id, nome, parceiro_id').eq('id', body.empresa_id).maybeSingle();
  if (!empresa || (a.tipo === 'parceiro' && empresa.parceiro_id !== a.parceiroId)) return NextResponse.json({ erro: 'Empresa não encontrada.' }, { status: 404 });
  const assunto = String(body.assunto || '').trim().slice(0, 160);
  const texto = String(body.texto || '').trim().slice(0, 8000);
  if (!assunto || !texto) return NextResponse.json({ erro: 'Preencha o assunto e a descrição.' }, { status: 422 });
  const prioridade: Prioridade = ['P1', 'P2', 'P3', 'P4'].includes(body.prioridade) ? body.prioridade : 'P3';
  const tipo: TipoChamado = ['duvida', 'dados', 'erro', 'melhoria'].includes(body.tipo) ? body.tipo : 'duvida';
  const canal = ['whatsapp', 'email', 'telefone'].includes(body.canal) ? body.canal : 'whatsapp';
  const { data: novo, error } = await db.from('chamados').insert({
    empresa_id: empresa.id, parceiro_id: empresa.parceiro_id || null,
    atendido_por: empresa.parceiro_id ? 'parceiro' : 'wegrow',
    aberto_por_nome: String(body.contato || '').slice(0, 120) || null,
    canal, tipo, prioridade, assunto, status: 'em_atendimento', responsavel_email: a.email,
    primeira_resposta_em: new Date().toISOString(), nao_lido_suporte: false,
    ...calcularPrazos(prioridade, new Date()),
  }).select('id').single();
  if (error || !novo) return NextResponse.json({ erro: 'Não foi possível abrir o chamado.' }, { status: 500 });
  await db.from('chamado_mensagens').insert({ chamado_id: novo.id, autor_tipo: 'sistema', autor_nome: a.nome, autor_email: a.email, texto: `Aberto pelo atendimento (${canal}).\n\n${texto}` });
  return NextResponse.json({ id: novo.id });
}

// Responder, nota interna, mudar status/prioridade/tipo, assumir, escalar ao N2, resolver.
export async function PATCH(request: Request) {
  const db = supabaseAdmin();
  const a = await atendente(request, db);
  if (!a) return NextResponse.json({ erro: 'Acesso restrito ao atendimento.' }, { status: 403 });
  let body: any;
  try { body = await request.json(); } catch { return NextResponse.json({ erro: 'Corpo inválido.' }, { status: 400 }); }
  const id = Number(body.id);
  const { data: c } = await escopo(db.from('chamados').select('*').eq('id', id), a).maybeSingle();
  if (!c) return NextResponse.json({ erro: 'Chamado não encontrado.' }, { status: 404 });

  const agora = new Date();
  const iso = agora.toISOString();
  const mud: Record<string, unknown> = { updated_at: iso };
  const registrar = (texto: string) => db.from('chamado_mensagens').insert({ chamado_id: id, autor_tipo: 'sistema', autor_nome: a.nome, autor_email: a.email, texto, interno: true });
  const retomarPrazo = () => {
    if (c.pausado_em && c.prazo_solucao) mud.prazo_solucao = new Date(new Date(c.prazo_solucao).getTime() + (agora.getTime() - new Date(c.pausado_em).getTime())).toISOString();
    mud.pausado_em = null;
  };

  if (body.acao === 'responder') {
    const texto = String(body.texto || '').trim().slice(0, 8000);
    const interno = !!body.interno;
    if (!texto) return NextResponse.json({ erro: 'Escreva a mensagem.' }, { status: 422 });
    const anexos = Array.isArray(body.anexos) ? await salvarAnexos(db, c.empresa_id, id, body.anexos) : [];
    await db.from('chamado_mensagens').insert({
      chamado_id: id, autor_tipo: a.tipo === 'parceiro' ? 'parceiro' : 'suporte', autor_nome: a.nome, autor_email: a.email, texto, interno, anexos,
    });
    if (!interno) {
      if (!c.primeira_resposta_em) mud.primeira_resposta_em = iso;
      if (c.status === 'novo') mud.status = 'em_atendimento';
      if (!c.responsavel_email) mud.responsavel_email = a.email;
      mud.nao_lido_cliente = true;
      await notificarUsuario(db, c.aberto_por, `Chamado #${id} respondido`, c.assunto, `/ajuda?chamado=${id}`);
      if (c.aberto_por_email) await enviarEmail([c.aberto_por_email], `Chamado #${id}: ${c.assunto}`, texto.slice(0, 1200), linkCliente(id));
    }
  } else if (body.acao === 'status') {
    const novo = body.status as StatusChamado;
    if (!STATUS_LABEL[novo]) return NextResponse.json({ erro: 'Status inválido.' }, { status: 422 });
    mud.status = novo;
    if (novo === 'aguardando_cliente' && !c.pausado_em) mud.pausado_em = iso;
    if (novo !== 'aguardando_cliente' && c.pausado_em) retomarPrazo();
    if (novo === 'resolvido') {
      mud.resolvido_em = iso;
      mud.solucao = String(body.solucao || '').trim().slice(0, 500) || c.solucao;
      mud.nao_lido_cliente = true;
      const txt = `Seu chamado foi resolvido${mud.solucao ? `: ${mud.solucao}` : '.'}\n\nSe ainda precisar de ajuda, é só responder em até 7 dias. Conte também como foi o atendimento, de 1 a 5.`;
      await db.from('chamado_mensagens').insert({ chamado_id: id, autor_tipo: 'sistema', autor_nome: a.nome, autor_email: a.email, texto: txt });
      await notificarUsuario(db, c.aberto_por, `Chamado #${id} resolvido`, c.assunto, `/ajuda?chamado=${id}`);
      if (c.aberto_por_email) await enviarEmail([c.aberto_por_email], `Chamado #${id} resolvido`, txt, linkCliente(id));
    }
    if (novo === 'fechado') mud.fechado_em = iso;
    if (novo === 'em_atendimento') { mud.resolvido_em = null; mud.fechado_em = null; }
    await registrar(`Status: ${STATUS_LABEL[c.status as StatusChamado]} → ${STATUS_LABEL[novo]}.`);
  } else if (body.acao === 'escalar') {
    Object.assign(mud, { status: 'encaminhado_n2', nivel: 'N2', nao_lido_suporte: true });
    if (c.pausado_em) retomarPrazo();
    const motivo = String(body.texto || '').trim().slice(0, 4000);
    await db.from('chamado_mensagens').insert({ chamado_id: id, autor_tipo: a.tipo === 'parceiro' ? 'parceiro' : 'suporte', autor_nome: a.nome, autor_email: a.email, texto: `Encaminhado ao N2.${motivo ? `\n\n${motivo}` : ''}`, interno: true });
    await enviarEmail(emailsSuporte(), `Chamado #${id} encaminhado ao N2`, `${c.assunto}\n\n${motivo}`, linkSuporte(id));
  } else if (body.acao === 'classificar') {
    const prioridade = ['P1', 'P2', 'P3', 'P4'].includes(body.prioridade) ? body.prioridade as Prioridade : c.prioridade as Prioridade;
    const tipo = ['duvida', 'dados', 'erro', 'melhoria'].includes(body.tipo) ? body.tipo : c.tipo;
    Object.assign(mud, { prioridade, tipo });
    if (prioridade !== c.prioridade) {
      // Prazos recalculados a partir da abertura, como se tivesse nascido com essa prioridade.
      const p = calcularPrazos(prioridade, new Date(c.created_at));
      mud.prazo_resposta = p.prazo_resposta;
      mud.prazo_solucao = p.prazo_solucao;
      if (prioridade === 'P1') await enviarEmail(emailsSuporte(), `P1 · Chamado #${id}: ${c.assunto}`, 'Chamado marcado como crítico (cliente parado). Primeira resposta em 30 minutos.', linkSuporte(id));
    }
    await registrar(`Classificado: ${prioridade}, ${tipo}.`);
  } else if (body.acao === 'assumir') {
    mud.responsavel_email = a.email;
    await registrar(`${a.email} assumiu o chamado.`);
  } else {
    return NextResponse.json({ erro: 'Ação inválida.' }, { status: 422 });
  }

  await db.from('chamados').update(mud).eq('id', id);
  return NextResponse.json({ ok: true });
}
