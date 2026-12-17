// Cobrança bancária Ailos (banco 085) emitida pelo software do cooperado — padrão CNAB 400.
// Fonte: "Manual Técnico de Cobrança Bancária – Padrão FEBRABAN 400 posições", Central Ailos,
// versão 06 (maio/2025), enviado pela Ailos na homologação da Trailer Travel (dez/2026).
//
// Aqui só tem conta e texto (sem banco de dados): nosso número, código de barras, linha
// digitável, arquivo de remessa e leitura do arquivo de retorno.

export type ConvenioAilos = {
  agencia: string;          // prefixo da agência, 4 dígitos (ex.: "0115")
  agenciaDv: string;        // dígito da agência (ex.: "5")
  conta: string;            // conta corrente SEM o dígito (ex.: "2379396")
  contaDv: string;          // dígito da conta (ex.: "1")
  convenio: string;         // convênio de cobrança, 6 dígitos (ex.: "115004")
  carteira: string;         // "01" — cobrança simples (a Ailos só trabalha com essa)
  variacao: string;         // variação da carteira (ex.: "001")
  beneficiarioNome: string;
  beneficiarioDocumento: string; // CNPJ ou CPF, só números
};

export type TituloAilos = {
  numeroBoleto: number;     // sequencial do cooperado, nunca repete nem volta
  seuNumero: string;        // nº do documento atribuído pela empresa (até 10)
  controleEmpresa?: string; // até 25, volta igual no retorno (usamos p/ achar a venda/parcela)
  vencimento: string;       // YYYY-MM-DD
  emissao: string;          // YYYY-MM-DD
  valor: number;            // R$
  especie?: 'DM' | 'DS';
  jurosMesPct?: number;     // juros ao mês em %, vira R$ por dia no arquivo (a Ailos só aceita R$/dia)
  multaPct?: number;        // multa em %, gera o registro tipo 5 (precisa estar liberado na cooperativa)
  descontoValor?: number;   // R$ até o vencimento
  mensagem?: string;        // até 40, impressa no boleto
  pagador: {
    nome: string;
    documento: string;      // CPF ou CNPJ, só números
    endereco: string;
    bairro: string;
    cep: string;
    cidade: string;
    uf: string;
  };
};

const soDigitos = (s: string | number | null | undefined) => String(s ?? '').replace(/\D/g, '');

// "Nas instruções e mensagens, utilizar somente letras maiúsculas, sem acentuação e sem cedilha"
// e "não pode conter caracteres especiais" (dicas de homologação).
export function textoCnab(s: string | null | undefined): string {
  return String(s ?? '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9 ,.\-/]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const num = (v: string | number, tam: number) => {
  const d = soDigitos(v);
  if (d.length > tam) throw new Error(`Campo numérico maior que ${tam} posições: ${d}`);
  return d.padStart(tam, '0');
};
const alfa = (v: string | null | undefined, tam: number) => textoCnab(v).slice(0, tam).padEnd(tam, ' ');
const brancos = (tam: number) => ' '.repeat(tam);
const centavos = (v: number) => Math.round((Number(v) || 0) * 100);

function ddmmaa(iso: string): string {
  const [a, m, d] = iso.slice(0, 10).split('-');
  return `${d}${m}${a.slice(2)}`;
}

// ---------------------------------------------------------------- dígitos verificadores

// Módulo 10 (linha digitável): pesos 2,1,2,1… da direita p/ esquerda, soma os algarismos.
// Juros ao mês (%) em R$ por dia, com mínimo de R$ 0,01 (em boleto pequeno 1% a.m. arredondava para zero).
export function jurosPorDia(t: Pick<TituloAilos, 'valor' | 'jurosMesPct'>): number {
  if (!t.jurosMesPct) return 0;
  return Math.max(1, centavos(t.valor * (t.jurosMesPct / 100) / 30)) / 100;
}

export function modulo10(numero: string): number {
  let soma = 0; let peso = 2;
  for (let i = numero.length - 1; i >= 0; i--) {
    let p = Number(numero[i]) * peso;
    if (p > 9) p = Math.floor(p / 10) + (p % 10);
    soma += p; peso = peso === 2 ? 1 : 2;
  }
  const dv = 10 - (soma % 10);
  return dv === 10 ? 0 : dv;
}

// Módulo 11 do código de barras: pesos 2..9 da direita p/ esquerda; resto 0 ou 1 (DV 11 ou 10) → 1.
export function modulo11CodigoBarras(numero: string): number {
  let soma = 0; let peso = 2;
  for (let i = numero.length - 1; i >= 0; i--) {
    soma += Number(numero[i]) * peso;
    peso = peso === 9 ? 2 : peso + 1;
  }
  const dv = 11 - (soma % 11);
  return dv === 0 || dv === 10 || dv === 11 ? 1 : dv;
}

// ---------------------------------------------------------------- boleto

// Fator de vencimento: desde 22/02/2025 o fator recomeça em 1000 (o 9999 caiu em 21/02/2025).
export function fatorVencimento(iso: string): string {
  const base = Date.UTC(2025, 1, 22);
  const [a, m, d] = iso.slice(0, 10).split('-').map(Number);
  const dias = Math.round((Date.UTC(a, m - 1, d) - base) / 86400000);
  if (dias < 0) throw new Error('Vencimento anterior a 22/02/2025 não é suportado.');
  return String(1000 + dias).padStart(4, '0');
}

// Nosso número = conta corrente com DV (8) + número do boleto (9) = 17 dígitos.
export function nossoNumero(c: ConvenioAilos, numeroBoleto: number): string {
  return num(c.conta + c.contaDv, 8) + num(numeroBoleto, 9);
}

// Campo livre (25): convênio (6) + conta com DV (8) + nº do boleto (9) + carteira (2).
function campoLivre(c: ConvenioAilos, numeroBoleto: number): string {
  return num(c.convenio, 6) + num(c.conta + c.contaDv, 8) + num(numeroBoleto, 9) + num(c.carteira, 2);
}

export function codigoBarras(c: ConvenioAilos, t: Pick<TituloAilos, 'numeroBoleto' | 'vencimento' | 'valor'>): string {
  const valor = num(centavos(t.valor), 10);
  const semDv = '085' + '9' + fatorVencimento(t.vencimento) + valor + campoLivre(c, t.numeroBoleto);
  const dv = modulo11CodigoBarras(semDv);
  return semDv.slice(0, 4) + dv + semDv.slice(4);
}

export function linhaDigitavel(barras: string): string {
  const livre = barras.slice(19);
  const c1 = barras.slice(0, 4) + livre.slice(0, 5);
  const c2 = livre.slice(5, 15);
  const c3 = livre.slice(15, 25);
  const f1 = c1 + modulo10(c1); const f2 = c2 + modulo10(c2); const f3 = c3 + modulo10(c3);
  return `${f1.slice(0, 5)}.${f1.slice(5)} ${f2.slice(0, 5)}.${f2.slice(5)} ${f3.slice(0, 5)}.${f3.slice(5)} ${barras[4]} ${barras.slice(5, 19)}`;
}

// ---------------------------------------------------------------- remessa

function header(c: ConvenioAilos, dataGravacao: string, sequencialRemessa: number): string {
  return '0' + '1' + 'REMESSA' + '01' + alfa('COBRANCA', 8) + brancos(7)
    + num(c.agencia, 4) + alfa(c.agenciaDv, 1) + num(c.conta, 8) + alfa(c.contaDv, 1)
    + '000000' + alfa(c.beneficiarioNome, 30) + alfa('085AILOS', 18)
    + ddmmaa(dataGravacao) + num(sequencialRemessa, 7) + brancos(22)
    + num(c.convenio, 7) + brancos(258) + '000001';
}

function detalhe(c: ConvenioAilos, t: TituloAilos, seq: number): string {
  const docBenef = soDigitos(c.beneficiarioDocumento);
  const docPag = soDigitos(t.pagador.documento);
  if (docPag === docBenef) throw new Error('O pagador não pode ser o próprio beneficiário.');
  const jurosDia = jurosPorDia(t);
  const linha = '7'
    + (docBenef.length === 14 ? '02' : '01') + num(docBenef, 14)
    + num(c.agencia, 4) + alfa(c.agenciaDv, 1) + num(c.conta, 8) + alfa(c.contaDv, 1)
    + num(c.convenio, 7)
    + alfa(t.controleEmpresa, 25)
    + nossoNumero(c, t.numeroBoleto)
    + '00' + '00' + brancos(3)
    + ' '                                 // 088: brancos = posições 352-391 são mensagem
    + brancos(3) + num(c.variacao, 3) + '0' + '000000'
    + brancos(5)                          // 102-106: tipo de cobrança simples
    + num(c.carteira, 2) + '01'           // 109-110: 01 = registro de título
    + alfa(t.seuNumero, 10)
    + ddmmaa(t.vencimento) + num(centavos(t.valor), 13)
    + '085' + '0000' + ' '
    + (t.especie === 'DS' ? '12' : '01') + 'N'
    + ddmmaa(t.emissao)
    + '00' + '00'                         // 157-158: sem protesto automático
    + num(centavos(jurosDia), 13) + '000000'
    + num(centavos(t.descontoValor || 0), 13) + num(0, 13) + num(0, 13)
    + (docPag.length === 14 ? '02' : '01') + num(docPag, 14)
    + alfa(t.pagador.nome, 37) + brancos(3)
    + alfa(t.pagador.endereco, 40) + alfa(t.pagador.bairro, 12)
    + num(t.pagador.cep, 8) + alfa(t.pagador.cidade, 15) + alfa(t.pagador.uf, 2)
    + alfa(t.mensagem, 40)
    + brancos(2) + ' ' + num(seq, 6);
  return linha;
}

function detalheMulta(t: TituloAilos, seq: number): string {
  const [a, m, d] = t.vencimento.slice(0, 10).split('-').map(Number);
  const dia = new Date(Date.UTC(a, m - 1, d + 1)).toISOString().slice(0, 10);
  return '5' + '99' + '2' + ddmmaa(dia) + num(centavos(t.multaPct || 0), 12) + brancos(372) + num(seq, 6);
}

export type Remessa = { conteudo: string; nomeArquivo: string; linhas: number };

export function gerarRemessa(c: ConvenioAilos, titulos: TituloAilos[], opts: { sequencialRemessa: number; dataGravacao: string }): Remessa {
  if (titulos.length === 0) throw new Error('Nenhum título na remessa.');
  const linhas: string[] = [header(c, opts.dataGravacao, opts.sequencialRemessa)];
  for (const t of titulos) {
    linhas.push(detalhe(c, t, linhas.length + 1));
    if (t.multaPct && t.multaPct > 0) linhas.push(detalheMulta(t, linhas.length + 1));
  }
  linhas.push('9' + brancos(393) + num(linhas.length + 1, 6));
  const ruim = linhas.findIndex(l => l.length !== 400);
  if (ruim >= 0) throw new Error(`Linha ${ruim + 1} da remessa com ${linhas[ruim].length} posições (precisa 400).`);
  // Nome: até 43 caracteres, .REM ou .TXT
  const nomeArquivo = `CB${ddmmaa(opts.dataGravacao)}${String(opts.sequencialRemessa).padStart(5, '0')}.REM`;
  return { conteudo: linhas.join('\r\n') + '\r\n', nomeArquivo, linhas: linhas.length };
}

// ---------------------------------------------------------------- retorno

export const OCORRENCIAS_RETORNO: Record<string, string> = {
  '02': 'Entrada confirmada', '03': 'Comando recusado', '06': 'Liquidação normal',
  '07': 'Desconto confirmado', '09': 'Baixa de título', '12': 'Abatimento concedido',
  '13': 'Abatimento cancelado', '14': 'Vencimento alterado', '15': 'Liquidação em cartório',
  '16': 'Juros alterados', '17': 'Liquidação após baixa', '19': 'Instrução de protesto recebida',
  '23': 'Encaminhado a cartório', '24': 'Protesto sustado', '25': 'Protestado e baixado',
  '26': 'Instrução rejeitada', '28': 'Débito de tarifas/custas',
};
export const OCORRENCIAS_PAGAS = ['06', '15', '17'];

export type RegistroRetorno = {
  nossoNumero: string; numeroBoleto: number; controleEmpresa: string; seuNumero: string;
  ocorrencia: string; ocorrenciaTexto: string; motivo: string;
  dataLiquidacao: string | null; dataCredito: string | null; vencimento: string | null;
  valorTitulo: number; valorTarifa: number; jurosMora: number; valorPago: number;
};

const isoDeDdmmaa = (s: string) => {
  if (!/^\d{6}$/.test(s) || s === '000000') return null;
  return `20${s.slice(4, 6)}-${s.slice(2, 4)}-${s.slice(0, 2)}`;
};
const reais = (s: string) => (Number(soDigitos(s)) || 0) / 100;

export function lerRetorno(conteudo: string): RegistroRetorno[] {
  return conteudo.split(/\r?\n/).filter(l => l[0] === '7' && l.length >= 400).map(l => {
    const nn = l.slice(63, 80);
    const ocorrencia = l.slice(108, 110);
    return {
      nossoNumero: nn, numeroBoleto: Number(nn.slice(8)),
      controleEmpresa: l.slice(38, 63).trim(), seuNumero: l.slice(116, 126).trim(),
      ocorrencia, ocorrenciaTexto: OCORRENCIAS_RETORNO[ocorrencia] || `Ocorrência ${ocorrencia}`,
      motivo: l.slice(86, 88),
      dataLiquidacao: isoDeDdmmaa(l.slice(110, 116)), dataCredito: isoDeDdmmaa(l.slice(175, 181)),
      vencimento: isoDeDdmmaa(l.slice(146, 152)),
      valorTitulo: reais(l.slice(152, 165)), valorTarifa: reais(l.slice(181, 188)),
      jurosMora: reais(l.slice(266, 279)), valorPago: reais(l.slice(305, 318)),
    };
  });
}
