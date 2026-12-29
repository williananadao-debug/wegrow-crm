// Tabela de preços do instalador (Financeiro → Regras → Planos e preços).
// Cada plano tem a mensalidade e a faixa da taxa de adesão; o valor exato da adesão de cada
// cliente é negociado pelo vendedor dentro da faixa e fica em rastreio_clientes.valor_adesao.
// Sem imports de servidor: usado no painel (cliente) e nas rotas.

export type Plano = { id: string; nome: string; mensalidade: number; bloqueio: boolean; adesao_min: number; adesao_max: number };

const num = (x: unknown, max = 100000) => {
  const v = Number(String(x ?? '').replace(',', '.'));
  return Number.isFinite(v) ? Math.min(max, Math.max(0, Math.round(v * 100) / 100)) : 0;
};

export function normalizarPlanos(x: unknown): Plano[] {
  if (!Array.isArray(x)) return [];
  const usados = new Set<string>();
  return x.slice(0, 20).map((p, i) => {
    const o = (p || {}) as Record<string, unknown>;
    const nome = String(o.nome || '').trim().slice(0, 60);
    let id = String(o.id || nome || `plano-${i + 1}`).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || `plano-${i + 1}`;
    while (usados.has(id)) id = `${id}-${i + 1}`;
    usados.add(id);
    const min = num(o.adesao_min), max = num(o.adesao_max);
    return { id, nome, mensalidade: num(o.mensalidade), bloqueio: Boolean(o.bloqueio), adesao_min: Math.min(min, max || min), adesao_max: Math.max(min, max) };
  }).filter(p => p.nome && p.mensalidade > 0);
}

export const fmtReal = (v: number) => 'R$ ' + Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Texto da faixa de adesão ("R$ 220,00 a R$ 300,00", ou um valor só). */
export function faixaAdesao(p: Plano) {
  if (!p.adesao_max) return 'sem adesão';
  return p.adesao_min === p.adesao_max ? fmtReal(p.adesao_max) : `${fmtReal(p.adesao_min)} a ${fmtReal(p.adesao_max)}`;
}
