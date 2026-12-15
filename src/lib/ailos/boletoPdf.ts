import PDFDocument from 'pdfkit';
import { ConvenioAilos, TituloAilos, codigoBarras, linhaDigitavel, nossoNumero } from './cnab400';

// Boleto Ailos 085 (recibo do pagador + ficha de compensação), um por página A4.
// Dimensões do manual: ficha 95–108 mm de altura; código de barras 103 x 13 mm, padrão ITF
// (intercalado 2 de 5).

export type BeneficiarioBoleto = { endereco: string }; // endereço impresso junto do nome

const MM = 72 / 25.4;
const brl = (v: number) => (Number(v) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dataBr = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/');
const docFmt = (d: string) => {
  const s = d.replace(/\D/g, '');
  return s.length === 14 ? s.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5')
    : s.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
};

// ITF: cada par de dígitos = 5 barras (1º dígito) intercaladas com 5 espaços (2º dígito).
const ITF: Record<string, string> = {
  '0': 'nnwwn', '1': 'wnnnw', '2': 'nwnnw', '3': 'wwnnn', '4': 'nnwnw',
  '5': 'wnwnn', '6': 'nwwnn', '7': 'nnnww', '8': 'wnnwn', '9': 'nwnwn',
};
function desenharItf(doc: PDFKit.PDFDocument, codigo: string, x: number, y: number, largura: number, altura: number) {
  const elementos: { barra: boolean; largo: boolean }[] = [];
  const push = (barra: boolean, largo: boolean) => elementos.push({ barra, largo });
  push(true, false); push(false, false); push(true, false); push(false, false); // início nnnn
  for (let i = 0; i < codigo.length; i += 2) {
    const a = ITF[codigo[i]]; const b = ITF[codigo[i + 1]];
    for (let k = 0; k < 5; k++) { push(true, a[k] === 'w'); push(false, b[k] === 'w'); }
  }
  push(true, true); push(false, false); push(true, false); // fim wnn
  const RAZAO = 3;
  const unidades = elementos.reduce((s, e) => s + (e.largo ? RAZAO : 1), 0);
  const fino = largura / unidades;
  let cx = x;
  for (const e of elementos) {
    const w = fino * (e.largo ? RAZAO : 1);
    if (e.barra) doc.rect(cx, y, w, altura).fill('#000');
    cx += w;
  }
}

type Celula = { rotulo: string; valor: string; w: number; alinhar?: 'left' | 'right'; negrito?: boolean };

function linhaCelulas(doc: PDFKit.PDFDocument, x: number, y: number, h: number, cels: Celula[]) {
  let cx = x;
  for (const c of cels) {
    doc.lineWidth(0.5).rect(cx, y, c.w, h).stroke('#000');
    doc.font('Helvetica').fontSize(5.5).fillColor('#000').text(c.rotulo, cx + 2, y + 1.5, { width: c.w - 4, lineBreak: false });
    doc.font(c.negrito ? 'Helvetica-Bold' : 'Helvetica').fontSize(8)
      .text(c.valor, cx + 2, y + h - 10, { width: c.w - 4, align: c.alinhar || 'left', lineBreak: false });
    cx += c.w;
  }
}

function cabecalhoBanco(doc: PDFKit.PDFDocument, x: number, y: number, w: number, logo: Buffer | null, direita: string) {
  if (logo) doc.image(logo, x, y + 1, { height: 20 });
  else doc.font('Helvetica-Bold').fontSize(12).text('AILOS', x, y + 6);
  const xb = x + 120;
  doc.lineWidth(1.5).moveTo(xb, y + 4).lineTo(xb, y + 22).stroke().moveTo(xb + 50, y + 4).lineTo(xb + 50, y + 22).stroke();
  doc.font('Helvetica-Bold').fontSize(14).text('085-0', xb, y + 7, { width: 50, align: 'center' });
  doc.font('Helvetica-Bold').fontSize(direita.length > 30 ? 10 : 9).text(direita, xb + 55, y + 9, { width: w - 175, align: 'right' });
  doc.lineWidth(1).moveTo(x, y + 23).lineTo(x + w, y + 23).stroke();
}

export async function gerarBoletosPdf(
  c: ConvenioAilos, titulos: TituloAilos[], benef: BeneficiarioBoleto, logo: Buffer | null,
): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margin: 0 });
  const partes: Buffer[] = [];
  doc.on('data', (b: Buffer) => partes.push(b));
  const fim = new Promise<Buffer>(res => doc.on('end', () => res(Buffer.concat(partes))));

  const X = 15 * MM; const W = 180 * MM; const H = 21;
  const agCod = `${c.agencia}-${c.agenciaDv} / ${c.conta}-${c.contaDv}`;
  const benefLinha = `${c.beneficiarioNome} - CNPJ ${docFmt(c.beneficiarioDocumento)}`;

  titulos.forEach((t, i) => {
    if (i > 0) doc.addPage();
    const barras = codigoBarras(c, t);
    const linha = linhaDigitavel(barras);
    const nn = nossoNumero(c, t.numeroBoleto);
    const juros = t.jurosMesPct ? `JUROS DE R$ ${brl(Math.round(t.valor * t.jurosMesPct / 100 / 30 * 100) / 100)} AO DIA APOS O VENCIMENTO.` : '';
    const multa = t.multaPct ? `MULTA DE ${brl(t.multaPct)}% APOS O VENCIMENTO.` : '';
    const instrucoes = [multa, juros, t.descontoValor ? `ATE O VENCIMENTO, DESCONTO DE R$ ${brl(t.descontoValor)}.` : '', t.mensagem || ''].filter(Boolean);
    const pagadorEnd = `${t.pagador.endereco} - ${t.pagador.bairro} - ${t.pagador.cidade}/${t.pagador.uf} - CEP ${t.pagador.cep.replace(/^(\d{5})(\d{3})$/, '$1-$2')}`;

    // ---------------- Recibo do pagador
    let y = 20 * MM;
    cabecalhoBanco(doc, X, y, W, logo, 'RECIBO DO PAGADOR');
    y += 26;
    linhaCelulas(doc, X, y, H, [
      { rotulo: 'Beneficiário', valor: benefLinha, w: W * 0.62 },
      { rotulo: 'Agência / Código do Beneficiário', valor: agCod, w: W * 0.2 },
      { rotulo: 'Vencimento', valor: dataBr(t.vencimento), w: W * 0.18, alinhar: 'right', negrito: true },
    ]); y += H;
    linhaCelulas(doc, X, y, H, [
      { rotulo: 'Pagador', valor: `${t.pagador.nome} - ${docFmt(t.pagador.documento)}`, w: W * 0.62 },
      { rotulo: 'Nosso Número', valor: nn, w: W * 0.2 },
      { rotulo: '(=) Valor do Documento', valor: brl(t.valor), w: W * 0.18, alinhar: 'right', negrito: true },
    ]); y += H;
    linhaCelulas(doc, X, y, H, [
      { rotulo: 'Nº do Documento', valor: t.seuNumero, w: W * 0.25 },
      { rotulo: 'Data do Documento', valor: dataBr(t.emissao), w: W * 0.2 },
      { rotulo: 'Endereço do Beneficiário', valor: benef.endereco, w: W * 0.55 },
    ]); y += H;
    doc.font('Helvetica').fontSize(6).text('Autenticação mecânica', X + W - 120, y + 3, { width: 120, align: 'right' });
    y += 30;

    // corte
    doc.lineWidth(0.5).dash(3, { space: 2 }).moveTo(X, y).lineTo(X + W, y).stroke().undash();
    doc.fontSize(6).text('Corte na linha pontilhada', X, y + 2);
    y += 18;

    // ---------------- Ficha de compensação
    cabecalhoBanco(doc, X, y, W, logo, linha);
    y += 26;
    const wD = W * 0.27; const wE = W - wD;
    linhaCelulas(doc, X, y, H, [
      { rotulo: 'Local de Pagamento', valor: 'Pagável preferencialmente nas cooperativas do sistema Ailos', w: wE }, // texto exigido pela Ailos (homologação 15/12/2026)
      { rotulo: 'Vencimento', valor: dataBr(t.vencimento), w: wD, alinhar: 'right', negrito: true },
    ]); y += H;
    linhaCelulas(doc, X, y, H, [
      { rotulo: 'Beneficiário', valor: benefLinha, w: wE },
      { rotulo: 'Agência / Código do Beneficiário', valor: agCod, w: wD, alinhar: 'right' },
    ]); y += H;
    linhaCelulas(doc, X, y, H, [
      { rotulo: 'Data do Documento', valor: dataBr(t.emissao), w: wE * 0.2 },
      { rotulo: 'Nº do Documento', valor: t.seuNumero, w: wE * 0.24 },
      { rotulo: 'Espécie Doc.', valor: t.especie || 'DM', w: wE * 0.14 },
      { rotulo: 'Aceite', valor: 'N', w: wE * 0.1 },
      { rotulo: 'Data Processamento', valor: dataBr(t.emissao), w: wE * 0.32 },
      { rotulo: 'Nosso Número', valor: nn, w: wD, alinhar: 'right' },
    ]); y += H;
    linhaCelulas(doc, X, y, H, [
      { rotulo: 'Uso do Banco', valor: '', w: wE * 0.2 },
      { rotulo: 'Carteira', valor: c.carteira, w: wE * 0.14 },
      { rotulo: 'Espécie', valor: 'R$', w: wE * 0.14 },
      { rotulo: 'Quantidade', valor: '', w: wE * 0.26 },
      { rotulo: 'Valor', valor: '', w: wE * 0.26 },
      { rotulo: '(=) Valor do Documento', valor: brl(t.valor), w: wD, alinhar: 'right', negrito: true },
    ]); y += H;
    // instruções (bloco alto à esquerda) + colunas de valores à direita
    const hInstr = H * 5;
    doc.lineWidth(0.5).rect(X, y, wE, hInstr).stroke();
    doc.font('Helvetica').fontSize(5.5).text('Instruções (Texto de responsabilidade do beneficiário)', X + 2, y + 1.5);
    doc.font('Helvetica').fontSize(8).text(instrucoes.join('\n'), X + 4, y + 12, { width: wE - 8, lineGap: 2 });
    ['(-) Desconto / Abatimento', '(-) Outras Deduções', '(+) Mora / Multa', '(+) Outros Acréscimos', '(=) Valor Cobrado'].forEach((r, k) => {
      linhaCelulas(doc, X + wE, y + k * H, H, [{ rotulo: r, valor: '', w: wD }]);
    });
    y += hInstr;
    doc.lineWidth(0.5).rect(X, y, W, 34).stroke();
    doc.font('Helvetica').fontSize(5.5).text('Pagador', X + 2, y + 1.5);
    doc.font('Helvetica-Bold').fontSize(8).text(`${t.pagador.nome} - CPF/CNPJ ${docFmt(t.pagador.documento)}`, X + 4, y + 9, { width: W - 8 });
    doc.font('Helvetica').fontSize(8).text(pagadorEnd, X + 4, y + 20, { width: W - 8 });
    y += 34;
    doc.font('Helvetica').fontSize(5.5).text('Sacador/Avalista', X + 2, y + 2);
    doc.text('Autenticação mecânica - Ficha de Compensação', X + W - 160, y + 2, { width: 160, align: 'right' });
    y += 12;
    desenharItf(doc, barras, X, y, 103 * MM, 13 * MM);
  });

  doc.end();
  return fim;
}
