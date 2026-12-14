import type { SupabaseClient } from '@supabase/supabase-js';

// Regras do POP-03 (manual de processos, 14/12/2026): prioridades, prazos em horário útil,
// status e avisos. Usado pelas três rotas de chamados (cliente, console WeGrow e parceiro).

import { somarMinutosUteis } from './chamadosRegras';
export * from './chamadosRegras';

// Fechamento automático: resolvido há 3 dias úteis sem resposta do cliente.
export async function fecharResolvidosAntigos(db: SupabaseClient) {
  const { data } = await db.from('chamados').select('id, resolvido_em').eq('status', 'resolvido').not('resolvido_em', 'is', null).limit(500);
  const agora = Date.now();
  const ids = (data || []).filter(c => somarMinutosUteis(new Date(c.resolvido_em), 3 * 10 * 60).getTime() < agora).map(c => c.id);
  if (ids.length) await db.from('chamados').update({ status: 'fechado', fechado_em: new Date().toISOString(), updated_at: new Date().toISOString() }).in('id', ids);
}

// ---------------------------------------------------------------- anexos

export type Anexo = { path: string; nome: string; tipo: string };

export async function salvarAnexos(db: SupabaseClient, empresaId: string, chamadoId: number, arquivos: { nome: string; tipo: string; base64: string }[]): Promise<Anexo[]> {
  const salvos: Anexo[] = [];
  for (const a of arquivos.slice(0, 3)) {
    const bytes = Buffer.from(a.base64.replace(/^data:[^,]+,/, ''), 'base64');
    if (bytes.length > 4 * 1024 * 1024) continue;
    if (!/^image\/|^application\/pdf$/.test(a.tipo)) continue;
    const ext = (a.nome.split('.').pop() || 'bin').replace(/[^a-z0-9]/gi, '').slice(0, 5).toLowerCase();
    const path = `${empresaId}/${chamadoId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
    const { error } = await db.storage.from('chamados').upload(path, bytes, { contentType: a.tipo });
    if (!error) salvos.push({ path, nome: a.nome.slice(0, 120), tipo: a.tipo });
  }
  return salvos;
}

export async function assinarAnexos<T extends { anexos?: Anexo[] }>(db: SupabaseClient, mensagens: T[]): Promise<(T & { anexos: (Anexo & { url: string | null })[] })[]> {
  return Promise.all(mensagens.map(async m => ({
    ...m,
    anexos: await Promise.all((m.anexos || []).map(async a => {
      const { data } = await db.storage.from('chamados').createSignedUrl(a.path, 3600);
      return { ...a, url: data?.signedUrl || null };
    })),
  })));
}

// ---------------------------------------------------------------- avisos

const ADMIN_EMAILS = () => (process.env.ADMIN_EMAILS || '').split(',').map(e => e.trim()).filter(Boolean);
const URL_BASE = () => process.env.NEXT_PUBLIC_APP_URL || 'https://www.wegrow.app.br';
const esc = (s: string) => s.replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]!));

export function emailsSuporte(): string[] {
  const s = (process.env.SUPORTE_EMAIL || '').split(',').map(e => e.trim()).filter(Boolean);
  return s.length ? s : ADMIN_EMAILS();
}

// Nunca derruba a ação: aviso que falha só vai pro log.
export async function enviarEmail(para: string[], assunto: string, texto: string, link: string) {
  const destino = Array.from(new Set(para.filter(Boolean)));
  if (!destino.length || !process.env.RESEND_API_KEY) return;
  try {
    const { Resend } = await import('resend');
    const resend = new Resend(process.env.RESEND_API_KEY);
    const html = `<div style="font-family:Inter,Segoe UI,Arial,sans-serif;background:#0F172A;color:#F8FAFC;padding:28px;border-radius:16px;max-width:560px">
<p style="color:#22C55E;font-size:11px;font-weight:900;letter-spacing:2px;margin:0 0 8px">WEGROW · CHAMADOS</p>
<p style="font-size:18px;font-weight:900;font-style:italic;margin:0 0 16px">${esc(assunto)}</p>
<p style="color:#CBD5E1;font-size:14px;line-height:1.6;white-space:pre-wrap;margin:0 0 20px">${esc(texto)}</p>
<a href="${link}" style="display:inline-block;background:#22C55E;color:#0F172A;font-weight:900;font-size:12px;letter-spacing:1px;padding:12px 18px;border-radius:12px;text-decoration:none">ABRIR CHAMADO</a></div>`;
    await resend.emails.send({ from: process.env.RESEND_FROM_EMAIL || 'WeGrow <onboarding@resend.dev>', to: destino, subject: assunto, html });
  } catch (err) {
    console.error('[chamados] e-mail', err);
  }
}

export async function notificarUsuario(db: SupabaseClient, userId: string | null, titulo: string, mensagem: string, link: string) {
  if (!userId) return;
  const { error } = await db.from('notifications').insert({ user_id: userId, titulo, mensagem, link, tipo: 'chamado', lida: false });
  if (error) console.error('[chamados] notificação', error.message);
}

export async function emailsDoParceiro(db: SupabaseClient, parceiroId: string | null): Promise<string[]> {
  if (!parceiroId) return [];
  const { data } = await db.from('parceiro_usuarios').select('email').eq('parceiro_id', parceiroId);
  return (data || []).map(u => u.email).filter(Boolean);
}

export const linkCliente = (id: number) => `${URL_BASE()}/ajuda?chamado=${id}`;
export const linkSuporte = (id: number) => `${URL_BASE()}/admin/chamados?chamado=${id}`;
export const linkParceiro = (id: number) => `${URL_BASE()}/parceiro/chamados?chamado=${id}`;
