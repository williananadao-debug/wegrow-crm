// Pontos de HOJE de um veículo, para o resumo do dia na janela do pin do mapa.
// Fica fora do MapaRastreio (que só carrega no navegador) para as páginas importarem direto.
import { supabase } from '@/lib/supabase';
import type { PontoTrajeto } from './MapaRastreio';

export type BuscarDia = (veiculoId: string) => Promise<PontoTrajeto[]>;

const inicioDeHoje = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };

/** App do cliente (sessão própria do app). */
export const buscarDiaApp: BuscarDia = async id => {
  const r = await fetch(`/api/rastreio/app/trajeto?veiculo=${id}&ini=${inicioDeHoje().toISOString()}&fim=${new Date().toISOString()}`, { cache: 'no-store' });
  const j = await r.json().catch(() => ({}));
  return (j.pontos || []) as PontoTrajeto[];
};

/** Painel da empresa (RLS do Supabase), em páginas de 1000 (limite do Supabase). */
export const buscarDiaPainel: BuscarDia = async id => {
  const ini = inicioDeHoje().toISOString(), todos: PontoTrajeto[] = [];
  for (let de = 0; de < 30000; de += 1000) {
    const { data } = await supabase.from('rastreio_posicoes').select('lat, lng, velocidade, registrado_em')
      .eq('veiculo_id', id).gte('registrado_em', ini).order('registrado_em').range(de, de + 999);
    if (!data?.length) break;
    todos.push(...(data as PontoTrajeto[]));
    if (data.length < 1000) break;
  }
  return todos;
};
