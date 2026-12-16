import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { processarCampanha, remetenteConfigurado, type Campanha } from '@/lib/campanhas';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

// Dias úteis de manhã: envia a fila das campanhas ATIVAS (1º e-mail dos aprovados + lembretes
// que venceram), respeitando o limite diário de cada uma. Sem remetente configurado, não faz nada.
export async function GET(request: Request) {
  if (request.headers.get('authorization') !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ erro: 'Não autorizado.' }, { status: 401 });
  }
  if (!remetenteConfigurado()) return NextResponse.json({ ok: true, pulado: 'sem_remetente' });
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  const { data: campanhas } = await db.from('wegrow_campanhas').select('*').eq('status', 'ativa');
  const resultado: Record<string, any> = {};
  for (const c of (campanhas || []) as Campanha[]) resultado[c.nome] = await processarCampanha(db, c);
  console.log('[cron/campanhas]', JSON.stringify(resultado));
  return NextResponse.json({ ok: true, resultado });
}
