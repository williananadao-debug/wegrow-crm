// Funções puras de trajeto (servidor e navegador).

/**
 * Enxuga o trajeto para o mapa/celular: tira as posições repetidas de veículo parado (mesmo lugar,
 * < 3 km/h), mantendo 1 a cada 10 min para a parada continuar aparecendo com o horário certo.
 */
export function compactarTrajeto<T extends { lat: number; lng: number; velocidade?: number | null; registrado_em?: string }>(pts: T[]): T[] {
  if (pts.length < 3) return pts;
  const out: T[] = [pts[0]];
  const dist = (a: T, b: T) => {
    const r = (g: number) => (g * Math.PI) / 180;
    const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
    return 2 * 6371000 * Math.asin(Math.sqrt(h));
  };
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i], ult = out[out.length - 1];
    const andando = Number(p.velocidade || 0) >= 3 || Number(pts[i + 1].velocidade || 0) >= 3 || Number(ult.velocidade || 0) >= 3;
    const longe = dist(ult, p) >= 25;
    const tempo = p.registrado_em && ult.registrado_em ? Date.parse(p.registrado_em) - Date.parse(ult.registrado_em) >= 10 * 60_000 : true;
    if (andando || longe || tempo) out.push(p);
  }
  out.push(pts[pts.length - 1]);
  return out;
}
