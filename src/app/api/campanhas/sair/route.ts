import { createClient } from '@supabase/supabase-js';

export const dynamic = 'force-dynamic';

// Descadastro público das campanhas (link no rodapé de todo e-mail + List-Unsubscribe).
// GET mostra a confirmação e já descadastra; POST atende o "one-click" dos provedores de e-mail.
const db = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });

async function descadastrar(token: string | null) {
  if (!token || !/^[0-9a-f-]{36}$/i.test(token)) return false;
  const s = db();
  const { data: c } = await s.from('wegrow_campanha_contatos').select('id, email').eq('token_saida', token).maybeSingle();
  if (!c) return false;
  if (c.email) await s.from('wegrow_campanha_descadastros').upsert({ email: c.email.toLowerCase(), origem: c.id });
  await s.from('wegrow_campanha_contatos').update({ status: 'descadastrou', proximo_envio_em: null, updated_at: new Date().toISOString() }).eq('id', c.id);
  return true;
}

const pagina = (ok: boolean) => new Response(`<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>WeGrow</title></head>
<body style="font-family:Arial,sans-serif;background:#f7f7f8;color:#18181b;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0">
<div style="background:#fff;border:1px solid #e4e4e7;border-radius:14px;padding:32px;max-width:420px;text-align:center">
<h1 style="font-size:18px;margin:0 0 10px">${ok ? 'Pronto, você não vai mais receber nossas mensagens.' : 'Link inválido ou expirado.'}</h1>
<p style="font-size:14px;color:#52525b;margin:0">${ok ? 'Desculpe o incômodo. — Equipe WeGrow' : 'Se quiser sair da lista, responda o e-mail pedindo e a gente remove.'}</p>
</div></body></html>`, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });

export async function GET(request: Request) {
  return pagina(await descadastrar(new URL(request.url).searchParams.get('t')));
}
export async function POST(request: Request) {
  const ok = await descadastrar(new URL(request.url).searchParams.get('t'));
  return new Response(ok ? 'ok' : 'invalido', { status: ok ? 200 : 400 });
}
