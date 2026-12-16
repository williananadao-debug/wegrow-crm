// Segmentos de cliente da WeGrow — usados nas metas comerciais do Financeiro (clientes novos
// por segmento) e no cadastro da empresa no Console. Mesma lista do check em empresas.segmento.
export const SEGMENTOS = ['emissora', 'fabrica', 'comercio', 'construcao', 'agro', 'servicos', 'outros'] as const;
export type Segmento = typeof SEGMENTOS[number];

export const SEGMENTO_LABEL: Record<Segmento, string> = {
  emissora: 'Emissoras',
  fabrica: 'Fábricas / Indústria',
  comercio: 'Comércio & Varejo',
  construcao: 'Construção',
  agro: 'Agro & Atacado',
  servicos: 'Serviços',
  outros: 'Outros',
};

/** Segmento livre da Prospecção ("Rádio & Mídia", "Indústria"…) → grupo da lista enxuta. */
export function segmentoDeTexto(t: string | null | undefined): Segmento | null {
  const s = (t || '').toLowerCase();
  if (!s.trim()) return null;
  if (/r[aá]dio|m[ií]dia|emissora|tv/.test(s)) return 'emissora';
  if (/ind[uú]stria|f[aá]brica|carroceria|metal/.test(s)) return 'fabrica';
  if (/com[eé]rcio|varejo|cdl|loja|ve[ií]culo/.test(s)) return 'comercio';
  if (/constru|engenharia|obra/.test(s)) return 'construcao';
  if (/agro|atacado/.test(s)) return 'agro';
  if (/servi[cç]o|transporte|log[ií]stica/.test(s)) return 'servicos';
  return 'outros';
}
