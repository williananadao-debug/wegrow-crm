import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/acessoEmpresa';
import { COOKIE_APP, obterSessaoApp, veiculoLiberado, type SessaoApp } from '@/lib/rastreioApp';
import type { SupabaseClient } from '@supabase/supabase-js';

export const dynamic = 'force-dynamic';

// App do cliente → Ajustes do veículo: velocidade máxima (alerta), hodômetro, manutenções por
// km/data (troca de óleo, revisão...) e horário de uso permitido. Só o titular altera; os avisos
// saem pelo mesmo motor do painel (alerta + notificação conforme as preferências).
const hoje = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });

async function veiculoDoCliente(db: SupabaseClient, s: SessaoApp, veiculoId: string) {
  if (!veiculoId || !veiculoLiberado(s, veiculoId)) return null;
  const { data } = await db.from('rastreio_veiculos').select('id, empresa_id, odometro_km')
    .eq('id', veiculoId).eq('cliente_id', s.clienteId).eq('empresa_id', s.empresaId).eq('status', 'ativo').maybeSingle();
  return data;
}

export async function GET(req: NextRequest) {
  const db = supabaseAdmin();
  const s = await obterSessaoApp(db, req.cookies.get(COOKIE_APP)?.value);
  if (!s) return NextResponse.json({ error: 'sem_sessao' }, { status: 401 });
  const veiculoId = req.nextUrl.searchParams.get('veiculoId') || '';
  const v0 = await veiculoDoCliente(db, s, veiculoId);
  if (!v0) return NextResponse.json({ error: 'Veículo não encontrado.' }, { status: 404 });
  const [{ data: v }, { data: manut }] = await Promise.all([
    db.from('rastreio_veiculos').select('limite_velocidade, odometro_km, horario_uso').eq('id', v0.id).maybeSingle(),
    db.from('rastreio_manutencoes').select('id, nome, intervalo_km, intervalo_dias, ultima_km, ultima_em, ativo').eq('veiculo_id', v0.id).order('created_at'),
  ]);
  return NextResponse.json({
    limite: v?.limite_velocidade ?? null, odometro: Number(v?.odometro_km || 0), horario: v?.horario_uso ?? null,
    manutencoes: manut || [], podeEditar: s.nome == null,
  });
}

export async function POST(req: NextRequest) {
  const db = supabaseAdmin();
  const s = await obterSessaoApp(db, req.cookies.get(COOKIE_APP)?.value);
  if (!s) return NextResponse.json({ error: 'sem_sessao' }, { status: 401 });
  if (s.nome != null) return NextResponse.json({ error: 'Só o titular da conta altera os ajustes.' }, { status: 403 });
  const c = await req.json().catch(() => ({}));
  const v = await veiculoDoCliente(db, s, String(c.veiculoId || ''));
  if (!v) return NextResponse.json({ error: 'Veículo não encontrado.' }, { status: 404 });
  const falhou = (e: { message: string } | null) => e ? NextResponse.json({ error: 'Não deu para salvar agora.' }, { status: 500 }) : NextResponse.json({ ok: true });

  switch (String(c.acao || '')) {
    case 'velocidade': {
      const lim = c.limite == null || c.limite === '' ? null : Math.round(Number(c.limite));
      if (lim != null && !(lim >= 20 && lim <= 250)) return NextResponse.json({ error: 'Velocidade entre 20 e 250 km/h.' }, { status: 400 });
      const { error } = await db.from('rastreio_veiculos').update({ limite_velocidade: lim }).eq('id', v.id);
      return falhou(error);
    }
    case 'odometro': {
      const km = Number(String(c.km ?? '').replace(/\./g, '').replace(',', '.'));
      if (!(km >= 0 && km < 5_000_000)) return NextResponse.json({ error: 'Informe o km do painel do veículo.' }, { status: 400 });
      const { error } = await db.from('rastreio_veiculos').update({ odometro_base_km: km, odometro_base_em: hoje(), odometro_km: km }).eq('id', v.id);
      return falhou(error);
    }
    case 'horario': {
      if (c.horario == null) return falhou((await db.from('rastreio_veiculos').update({ horario_uso: null, alerta_horario_em: null }).eq('id', v.id)).error);
      const dias = (Array.isArray(c.horario.dias) ? c.horario.dias : []).map(Number).filter((d: number) => d >= 0 && d <= 6);
      const hh = (x: unknown) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(x)) ? String(x) : null;
      const inicio = hh(c.horario.inicio), fim = hh(c.horario.fim);
      if (!dias.length || !inicio || !fim) return NextResponse.json({ error: 'Escolha os dias e o horário.' }, { status: 400 });
      const { error } = await db.from('rastreio_veiculos').update({ horario_uso: { dias: [...new Set(dias)].sort(), inicio, fim }, alerta_horario_em: null }).eq('id', v.id);
      return falhou(error);
    }
    case 'manut-criar': {
      const nome = String(c.nome || '').trim().slice(0, 60);
      const km = c.km ? Math.round(Number(c.km)) : null, dias = c.dias ? Math.round(Number(c.dias)) : null;
      if (!nome) return NextResponse.json({ error: 'Dê um nome (ex.: Troca de óleo).' }, { status: 400 });
      if (!(km && km > 0) && !(dias && dias > 0)) return NextResponse.json({ error: 'Informe a cada quantos km ou dias.' }, { status: 400 });
      const { count } = await db.from('rastreio_manutencoes').select('id', { count: 'exact', head: true }).eq('veiculo_id', v.id);
      if ((count || 0) >= 20) return NextResponse.json({ error: 'Limite de 20 itens por veículo.' }, { status: 400 });
      // "Última vez": o km/data informados pelo cliente; sem isso, conta a partir de agora
      const ultimaKm = c.ultimaKm !== undefined && c.ultimaKm !== '' ? Number(String(c.ultimaKm).replace(/\./g, '').replace(',', '.')) : Number(v.odometro_km || 0);
      const ultimaEm = /^\d{4}-\d{2}-\d{2}$/.test(String(c.ultimaEm || '')) ? String(c.ultimaEm) : hoje();
      const { error } = await db.from('rastreio_manutencoes').insert({
        empresa_id: v.empresa_id, veiculo_id: v.id, nome, intervalo_km: km && km > 0 ? km : null, intervalo_dias: dias && dias > 0 ? dias : null,
        ultima_km: ultimaKm >= 0 ? ultimaKm : Number(v.odometro_km || 0), ultima_em: ultimaEm,
      });
      return falhou(error);
    }
    case 'manut-feito': {
      const { error } = await db.from('rastreio_manutencoes').update({ ultima_km: Number(v.odometro_km || 0), ultima_em: hoje(), avisado_em: null })
        .eq('id', String(c.id || '')).eq('veiculo_id', v.id);
      return falhou(error);
    }
    case 'manut-excluir': {
      const { error } = await db.from('rastreio_manutencoes').delete().eq('id', String(c.id || '')).eq('veiculo_id', v.id);
      return falhou(error);
    }
  }
  return NextResponse.json({ error: 'Ação inválida.' }, { status: 400 });
}
