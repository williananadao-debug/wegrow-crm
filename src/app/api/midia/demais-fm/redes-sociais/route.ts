import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { buscarRedesSociais } from '@/lib/demais-fm-api';

export const dynamic = 'force-dynamic';

function supabaseAdmin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } }
  );
}

async function verificarUsuario(request: Request) {
  const token = request.headers.get('authorization')?.replace('Bearer ', '');
  if (!token) return null;
  const db = supabaseAdmin();
  const { data: { user } } = await db.auth.getUser(token);
  if (!user) return null;
  const { data: perfil } = await db.from('profiles').select('empresa_id').eq('id', user.id).single();
  if (!perfil?.empresa_id) return null;
  return { user, empresa_id: perfil.empresa_id };
}

export async function GET(request: Request) {
  if (!process.env.DEMAIS_FM_API_BASE_URL || !process.env.DEMAIS_FM_API_KEY) {
    return NextResponse.json({ erro: 'DEMAIS_FM_API_BASE_URL/DEMAIS_FM_API_KEY não configuradas no servidor.' }, { status: 503 });
  }

  const auth = await verificarUsuario(request);
  if (!auth || auth.empresa_id !== (process.env.DEMAIS_FM_EMPRESA_ID || '11111111-1111-1111-1111-111111111111')) {
    // Dados internos da Demais FM (audiência, receita, monetização): só a própria empresa vê.
    return NextResponse.json({ erro: 'Acesso negado.' }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const ano = searchParams.get('ano') ? Number(searchParams.get('ano')) : undefined;
  const mes = searchParams.get('mes') ? Number(searchParams.get('mes')) : undefined;
  const emissora = searchParams.get('emissora') || undefined;

  try {
    const dados = await buscarRedesSociais(ano, mes, emissora);
    return NextResponse.json(dados);
  } catch (err: any) {
    return NextResponse.json({ erro: `Erro ao consultar a API Demais FM: ${err.message}` }, { status: 502 });
  }
}
