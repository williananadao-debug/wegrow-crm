// Apps com a marca do instalador (apps/rastreio-nativo/marcas/<marca>): qual empresa cada um representa.
// O app nativo se identifica pelo user-agent "WeGrowMarca/<marca>"; no navegador vale ?marca=<marca>
// (fica guardado no aparelho). Serve para a tela de login já sair com o logo, o nome e a cor da empresa.
export const MARCAS_APP: Record<string, string> = {
  steil: 'a831842e-6117-419e-8c36-8627a6e51ea5',
};

/** Ícones e nome de cada marca no celular (tela inicial do iPhone/Android pelo navegador). */
export const ICONES_MARCA: Record<string, { nome: string; curto: string; pasta: string; cor: string }> = {
  steil: { nome: 'STEIL Rastreamento', curto: 'STEIL', pasta: '/marcas/steil', cor: '#2E6CF2' },
};

/** Empresa → marca (para quem entra sem ?marca= mas é cliente de uma empresa com app próprio). */
export function marcaDaEmpresa(empresaId: string): string | null {
  return Object.entries(MARCAS_APP).find(([, id]) => id === empresaId)?.[0] || null;
}
