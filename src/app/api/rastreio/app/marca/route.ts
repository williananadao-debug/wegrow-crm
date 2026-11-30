import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/acessoEmpresa';
import { MARCAS_APP } from '@/lib/rastreioMarcas';

export const dynamic = 'force-dynamic';

// Público: nome, logo e cor da empresa da marca, para a tela de login do app (antes de entrar).
export async function GET(req: NextRequest) {
  const id = MARCAS_APP[String(req.nextUrl.searchParams.get('m') || '').toLowerCase()];
  if (!id) return NextResponse.json({ error: 'Marca não encontrada.' }, { status: 404 });
  const { data } = await supabaseAdmin().from('empresas').select('nome, logo_url, cor_primaria').eq('id', id).maybeSingle();
  if (!data) return NextResponse.json({ error: 'Marca não encontrada.' }, { status: 404 });
  return NextResponse.json({ nome: data.nome, logo: data.logo_url || null, cor: data.cor_primaria || '#38BDF8' },
    { headers: { 'Cache-Control': 'public, max-age=300' } });
}
