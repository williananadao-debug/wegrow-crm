// Regras do POP-03 sem dependência de servidor: rótulos, prazos e situação do prazo.
// Pode ser importado pelas telas (cliente) e pelas rotas.

export type StatusChamado = 'novo' | 'em_atendimento' | 'aguardando_cliente' | 'encaminhado_n2' | 'resolvido' | 'fechado';
export type Prioridade = 'P1' | 'P2' | 'P3' | 'P4';
export type TipoChamado = 'duvida' | 'dados' | 'erro' | 'melhoria';

export const STATUS_LABEL: Record<StatusChamado, string> = {
  novo: 'Novo', em_atendimento: 'Em atendimento', aguardando_cliente: 'Aguardando cliente',
  encaminhado_n2: 'Encaminhado ao N2', resolvido: 'Resolvido', fechado: 'Fechado',
};
export const TIPO_LABEL: Record<TipoChamado, string> = {
  duvida: 'Dúvida de uso', dados: 'Ajuste de dados', erro: 'Erro no sistema', melhoria: 'Sugestão de melhoria',
};
export const PRIORIDADE_LABEL: Record<Prioridade, string> = {
  P1: 'P1 · Crítica', P2: 'P2 · Alta', P3: 'P3 · Normal', P4: 'P4 · Melhoria',
};
export const STATUS_ABERTOS: StatusChamado[] = ['novo', 'em_atendimento', 'aguardando_cliente', 'encaminhado_n2'];

// Prazos do POP-03, item 4. P1 corre 24 h por dia; os demais só em horário útil
// (segunda a sexta, 8 h às 18 h de Brasília = 10 h úteis por dia). P4 não tem prazo de solução.
const SLA: Record<Prioridade, { respostaMin: number; solucaoMin: number | null; corrido: boolean }> = {
  P1: { respostaMin: 30, solucaoMin: 4 * 60, corrido: true },
  P2: { respostaMin: 2 * 60, solucaoMin: 10 * 60, corrido: false },
  P3: { respostaMin: 4 * 60, solucaoMin: 20 * 60, corrido: false },
  P4: { respostaMin: 10 * 60, solucaoMin: null, corrido: false },
};

const BRT = -3 * 60; // Brasil sem horário de verão desde 2019
const INICIO_DIA = 8 * 60, FIM_DIA = 18 * 60;

// Soma minutos úteis a partir de uma data (UTC), pulando noites e fins de semana.
export function somarMinutosUteis(inicio: Date, minutos: number): Date {
  let t = new Date(inicio.getTime() + BRT * 60000); // relógio de Brasília em campos UTC
  let resta = minutos;
  for (let guarda = 0; guarda < 400 && resta > 0; guarda++) {
    const dow = t.getUTCDay();
    const min = t.getUTCHours() * 60 + t.getUTCMinutes();
    if (dow === 0 || dow === 6 || min >= FIM_DIA) {
      t = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate() + 1, 8, 0));
      continue;
    }
    if (min < INICIO_DIA) { t = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate(), 8, 0)); continue; }
    const usa = Math.min(resta, FIM_DIA - min);
    t = new Date(t.getTime() + usa * 60000);
    resta -= usa;
  }
  return new Date(t.getTime() - BRT * 60000);
}

const somar = (inicio: Date, minutos: number, corrido: boolean) =>
  corrido ? new Date(inicio.getTime() + minutos * 60000) : somarMinutosUteis(inicio, minutos);

export function calcularPrazos(prioridade: Prioridade, abertoEm: Date) {
  const s = SLA[prioridade];
  return {
    prazo_resposta: somar(abertoEm, s.respostaMin, s.corrido).toISOString(),
    prazo_solucao: s.solucaoMin == null ? null : somar(abertoEm, s.solucaoMin, s.corrido).toISOString(),
  };
}

// Situação do prazo para a fila: vencido, vence em até 1 h, ou ok.
export function situacaoPrazo(c: { status: string; prazo_resposta: string | null; prazo_solucao: string | null; primeira_resposta_em: string | null; pausado_em: string | null }, agora = new Date()) {
  if (!STATUS_ABERTOS.includes(c.status as StatusChamado) || c.pausado_em) return { alvo: null as string | null, estado: 'ok' as const };
  const alvo = !c.primeira_resposta_em ? c.prazo_resposta : c.prazo_solucao;
  if (!alvo) return { alvo: null, estado: 'ok' as const };
  const falta = new Date(alvo).getTime() - agora.getTime();
  return { alvo, estado: falta < 0 ? 'vencido' as const : falta < 3600000 ? 'atencao' as const : 'ok' as const };
}
