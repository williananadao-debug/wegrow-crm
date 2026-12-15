import { supabase } from './supabase';

// Navegador: cabeçalhos JSON + token da sessão, para rotas que exigem login.
export async function cabecalhosJson(): Promise<Record<string, string>> {
  const { data: { session } } = await supabase.auth.getSession();
  return { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token || ''}` };
}
