import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/acessoEmpresa';
import { COOKIE_APP, obterSessaoApp, soVeiculosDaSessao } from '@/lib/rastreioApp';
import { compactarTrajeto, posicoesDoPeriodo } from '@/lib/rastreioResumo';

export const dynamic = 'force-dynamic';

// Trajeto de um dia (ini/fim em ISO, calculados no fuso do celular) de um veículo do cliente.
export async function GET(req: NextRequest) {
  const db = supabaseAdmin();
  const s = await obterSessaoApp(db, req.cookies.get(COOKIE_APP)?.value);
  if (!s) return NextResponse.json({ error: 'sem_sessao' }, { status: 401 });
  const sp = req.nextUrl.searchParams;
  const veiculoId = sp.get('veiculo') || '';
  const ini = new Date(sp.get('ini') || ''), fim = new Date(sp.get('fim') || '');
  if (isNaN(+ini) || isNaN(+fim) || +fim - +ini > 2 * 86400_000 || +fim < +ini) {
    return NextResponse.json({ error: 'Período inválido.' }, { status: 400 });
  }
  const { data: v } = await soVeiculosDaSessao(db.from('rastreio_veiculos').select('id').eq('id', veiculoId), s).maybeSingle();
  if (!v) return NextResponse.json({ error: 'Veículo não encontrado.' }, { status: 404 });
  const pts = await posicoesDoPeriodo(db, v.id, ini.toISOString(), fim.toISOString());
  return NextResponse.json({ pontos: compactarTrajeto(pts) });
}
