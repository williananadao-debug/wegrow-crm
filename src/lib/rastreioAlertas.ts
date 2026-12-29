// Categorias de alerta que o cliente escolhe no app ("Quais alertas receber"), comuns ao
// servidor (push, lista do app) e à tela. Sem imports de servidor.
//
// "bateria" não é um tipo de evento próprio: é o alarme (tipo 'alarme') de bateria do veículo
// cortada / rastreador sem energia do veículo — separado para o cliente poder ligar um alerta
// sonoro só para ele (furto de bateria). Os demais usos de 'alarme' (central, relatórios) não mudam.

const BATERIA = /bateria do ve[ií]culo cortada|sem energia do ve[ií]culo/i;

export function categoriaAlerta(tipo: string, mensagem: string | null | undefined) {
  return tipo === 'alarme' && BATERIA.test(mensagem || '') ? 'bateria' : tipo;
}

/** Chave da preferência de alerta sonoro de uma categoria, dentro de rastreio_clientes.app_alertas. */
export const chaveSom = (categoria: string) => `som_${categoria}`;
