import { createClient } from '@supabase/supabase-js';

// Servidor: identifica quem chamou a rota pelo token (Authorization: Bearer) e devolve a
// empresa do PERFIL. Nunca confie no empresa_id que vem no corpo da requisição.
export async function usuarioDaRequisicao(req: Request): Promise<{ userId: string; email: string | null; empresa_id: string; cargo: string | null } | null> {
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) return null;
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  const { data: { user } } = await db.auth.getUser(token);
  if (!user) return null;
  const { data: perfil } = await db.from('profiles').select('empresa_id, cargo').eq('id', user.id).single();
  if (!perfil?.empresa_id) return null;
  return { userId: user.id, email: user.email ?? null, empresa_id: perfil.empresa_id, cargo: perfil.cargo ?? null };
}
