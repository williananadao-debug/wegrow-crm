import { aalDoToken } from '@/lib/mfa';
import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { gerarMensagens, processarCampanha, remetenteConfigurado, type Campanha, type Contato } from '@/lib/campanhas';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const ADMIN_EMAILS = (process.env.ADMIN_EMAILS || '').split(',').map(e => e.trim()).filter(Boolean);
const db = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });

async function verificarAdmin(request: Request) {
  const token = request.headers.get('authorization')?.replace('Bearer ', '');
  if (!token) return null;
  const { data: { user } } = await db().auth.getUser(token);
  if (!user || !ADMIN_EMAILS.includes(user.email || '') || aalDoToken(token) !== 'aal2') return null;
  return user;
}
const negado = () => NextResponse.json({ erro: 'Acesso negado.' }, { status: 403 });
const agora = () => new Date().toISOString();

const CAMPOS_CAMPANHA = ['nome', 'produto', 'pitch', 'assinatura', 'status', 'limite_diario', 'dias_lembrete'];
const CAMPOS_CONTATO = ['empresa', 'cidade', 'segmento', 'contexto', 'site', 'email', 'instagram', 'telefone', 'fit', 'status',
  'email_assunto', 'email_corpo', 'lembretes', 'instagram_msg', 'roteiro_ligacao'];
const so = (obj: any, campos: string[]) => Object.fromEntries(Object.entries(obj || {}).filter(([k]) => campos.includes(k)));
const limpaEmail = (s: any) => { const m = String(s || '').toLowerCase().match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/); return m ? m[0] : null; };
const limpaInsta = (s: any) => { const t = String(s || '').trim().replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').replace(/^@/, '').replace(/[/?].*$/, ''); return t || null; };

export async function GET(request: Request) {
  if (!await verificarAdmin(request)) return negado();
  const id = new URL(request.url).searchParams.get('id');
  const s = db();
  if (id) {
    const [{ data: campanha, error }, { data: contatos }] = await Promise.all([
      s.from('wegrow_campanhas').select('*').eq('id', id).maybeSingle(),
      s.from('wegrow_campanha_contatos').select('*').eq('campanha_id', id).order('created_at'),
    ]);
    if (error) return NextResponse.json({ erro: error.message }, { status: 500 });
    return NextResponse.json({ campanha, contatos: contatos || [], remetente: remetenteConfigurado() });
  }
  const { data: campanhas, error } = await s.from('wegrow_campanhas').select('*').order('created_at', { ascending: false });
  if (error?.code === '42P01' || error?.code === 'PGRST205') return NextResponse.json({ semTabela: true, campanhas: [] });
  if (error) return NextResponse.json({ erro: error.message }, { status: 500 });
  const { data: cts } = await s.from('wegrow_campanha_contatos').select('campanha_id, status');
  const resumo: Record<string, Record<string, number>> = {};
  for (const c of cts || []) { (resumo[c.campanha_id] ||= {})[c.status] = (resumo[c.campanha_id][c.status] || 0) + 1; }
  const { data: prospects } = await s.from('wegrow_prospects').select('id, nome, cidade, segmento, status, contato, whatsapp').order('nome');
  return NextResponse.json({ campanhas: campanhas || [], resumo, prospects: prospects || [], remetente: remetenteConfigurado() });
}

export async function POST(request: Request) {
  if (!await verificarAdmin(request)) return negado();
  let body: any;
  try { body = await request.json(); } catch { return NextResponse.json({ erro: 'Corpo inválido.' }, { status: 400 }); }
  const s = db();

  if (body.acao === 'criar') {
    if (!body.nome?.trim()) return NextResponse.json({ erro: 'Dê um nome à campanha.' }, { status: 422 });
    const { data, error } = await s.from('wegrow_campanhas').insert([so(body, CAMPOS_CAMPANHA)]).select().single();
    if (error) return NextResponse.json({ erro: error.message }, { status: 500 });
    return NextResponse.json({ campanha: data });
  }

  if (body.acao === 'importar') {
    const campanha_id = body.campanha_id;
    const linhas: any[] = [];
    if (Array.isArray(body.prospect_ids) && body.prospect_ids.length) {
      const { data: ps } = await s.from('wegrow_prospects').select('*').in('id', body.prospect_ids);
      for (const p of ps || []) linhas.push({
        campanha_id, prospect_id: p.id, empresa: p.nome, cidade: p.cidade, segmento: p.segmento,
        contexto: [p.estrategia, p.notas, p.faturamento_nota].filter(Boolean).join(' · ') || null,
        email: limpaEmail(p.contato), telefone: p.whatsapp || null,
      });
    }
    for (const c of body.contatos || []) {
      if (!c.empresa?.trim()) continue;
      linhas.push({ ...so(c, CAMPOS_CONTATO), campanha_id, email: limpaEmail(c.email), instagram: limpaInsta(c.instagram), status: 'novo' });
    }
    // Não duplica empresa já presente na campanha.
    const { data: existentes } = await s.from('wegrow_campanha_contatos').select('empresa').eq('campanha_id', campanha_id);
    const ja = new Set((existentes || []).map(e => e.empresa.trim().toLowerCase()));
    const novas = linhas.filter(l => { const k = l.empresa.trim().toLowerCase(); if (ja.has(k)) return false; ja.add(k); return true; });
    if (!novas.length) return NextResponse.json({ inseridos: 0 });
    const { error } = await s.from('wegrow_campanha_contatos').insert(novas);
    if (error) return NextResponse.json({ erro: error.message }, { status: 500 });
    return NextResponse.json({ inseridos: novas.length, ignorados: linhas.length - novas.length });
  }

  if (body.acao === 'gerar') {
    const ids: string[] = (body.ids || []).slice(0, 8);
    const { data: ct } = await s.from('wegrow_campanha_contatos').select('*').in('id', ids);
    if (!ct?.length) return NextResponse.json({ gerados: 0 });
    const { data: camp } = await s.from('wegrow_campanhas').select('*').eq('id', ct[0].campanha_id).single();
    const resultados = await Promise.allSettled((ct as Contato[]).map(async c => {
      const m = await gerarMensagens(camp as Campanha, c);
      await s.from('wegrow_campanha_contatos').update({ ...m, status: c.status === 'novo' ? 'pronto' : c.status, erro: null, updated_at: agora() }).eq('id', c.id);
    }));
    const erros = resultados.flatMap((r, i) => r.status === 'rejected' ? [`${ct[i].empresa}: ${(r.reason as Error).message}`] : []);
    return NextResponse.json({ gerados: resultados.length - erros.length, erros });
  }

  if (body.acao === 'aprovar') {
    const { data: ct } = await s.from('wegrow_campanha_contatos').select('id, email, email_corpo, status').in('id', body.ids || []);
    const ok = (ct || []).filter(c => c.email && c.email_corpo && ['pronto', 'erro'].includes(c.status)).map(c => c.id);
    if (ok.length) await s.from('wegrow_campanha_contatos').update({ status: 'aprovado', proximo_envio_em: agora(), erro: null, updated_at: agora() }).in('id', ok);
    return NextResponse.json({ aprovados: ok.length, pulados: (body.ids || []).length - ok.length });
  }

  if (body.acao === 'enviar_agora') {
    const { data: camp } = await s.from('wegrow_campanhas').select('*').eq('id', body.campanha_id).single();
    if (!camp) return NextResponse.json({ erro: 'Campanha não encontrada.' }, { status: 404 });
    if (camp.status !== 'ativa') return NextResponse.json({ erro: 'Ative a campanha antes de enviar.' }, { status: 422 });
    if (!remetenteConfigurado()) return NextResponse.json({ erro: 'Falta configurar o remetente de campanhas (CAMPANHA_FROM_EMAIL) na Vercel.' }, { status: 422 });
    return NextResponse.json(await processarCampanha(s, camp as Campanha));
  }

  if (body.acao === 'instagram') {
    await s.from('wegrow_campanha_contatos').update({ instagram_enviado_em: agora(), updated_at: agora() }).eq('id', body.id);
    return NextResponse.json({ ok: true });
  }

  // Resultado da conversa: para a sequência e, se interessou, leva pro funil da Prospecção.
  if (body.acao === 'resultado') {
    const status = body.status;
    if (!['respondeu', 'interessado', 'sem_interesse'].includes(status)) return NextResponse.json({ erro: 'Status inválido.' }, { status: 422 });
    const { data: c } = await s.from('wegrow_campanha_contatos').select('*').eq('id', body.id).single();
    if (!c) return NextResponse.json({ erro: 'Contato não encontrado.' }, { status: 404 });
    let prospect_id = c.prospect_id;
    if (status === 'interessado') {
      const { data: camp } = await s.from('wegrow_campanhas').select('nome').eq('id', c.campanha_id).single();
      const nota = `Interessou pela campanha "${camp?.nome}" em ${new Date().toLocaleDateString('pt-BR')}.`;
      if (prospect_id) {
        const { data: p } = await s.from('wegrow_prospects').select('notas').eq('id', prospect_id).single();
        await s.from('wegrow_prospects').update({ status: 'avancado', notas: [p?.notas, nota].filter(Boolean).join('\n'), updated_at: agora() }).eq('id', prospect_id);
      } else {
        const { data: p } = await s.from('wegrow_prospects').insert([{
          nome: c.empresa, cidade: c.cidade, segmento: c.segmento, status: 'avancado', canal: 'direto', fonte: `Campanha: ${camp?.nome}`,
          contato: c.email, whatsapp: c.telefone, notas: [c.contexto, nota].filter(Boolean).join('\n'),
        }]).select('id').single();
        prospect_id = p?.id || null;
      }
    }
    await s.from('wegrow_campanha_contatos').update({ status, prospect_id, proximo_envio_em: null, updated_at: agora() }).eq('id', c.id);
    return NextResponse.json({ ok: true, prospect_id });
  }

  return NextResponse.json({ erro: 'Ação desconhecida.' }, { status: 400 });
}

export async function PATCH(request: Request) {
  if (!await verificarAdmin(request)) return negado();
  const body = await request.json().catch(() => ({}));
  const s = db();
  if (body.campanha_id) {
    const { error } = await s.from('wegrow_campanhas').update({ ...so(body, CAMPOS_CAMPANHA), updated_at: agora() }).eq('id', body.campanha_id);
    if (error) return NextResponse.json({ erro: error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
  }
  if (body.id) {
    const campos: any = so(body, CAMPOS_CONTATO);
    if ('email' in campos) campos.email = limpaEmail(campos.email);
    if ('instagram' in campos) campos.instagram = limpaInsta(campos.instagram);
    const { error } = await s.from('wegrow_campanha_contatos').update({ ...campos, updated_at: agora() }).eq('id', body.id);
    if (error) return NextResponse.json({ erro: error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
  }
  return NextResponse.json({ erro: 'Informe o que alterar.' }, { status: 400 });
}

export async function DELETE(request: Request) {
  if (!await verificarAdmin(request)) return negado();
  const p = new URL(request.url).searchParams;
  const s = db();
  if (p.get('contato')) await s.from('wegrow_campanha_contatos').delete().eq('id', p.get('contato')!);
  else if (p.get('campanha')) await s.from('wegrow_campanhas').delete().eq('id', p.get('campanha')!);
  else return NextResponse.json({ erro: 'Informe o que apagar.' }, { status: 400 });
  return NextResponse.json({ ok: true });
}
