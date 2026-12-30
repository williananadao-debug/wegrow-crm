// Endereço do cliente para o cadastro no Asaas da WeGrow. Sem CEP/endereço o Asaas recusa a
// NFS-e (erro do fechamento de 30/11/2026), então o cliente já nasce completo:
//  1) endereço oficial do CNPJ na Receita (BrasilAPI, do servidor);
//  2) MEI tem o endereço escondido pela Receita (LGPD) → usa o texto de clientes_wegrow.endereco
//     ("Rua X, 270 - Bairro, Cidade/UF - CEP 88309-260").
// Os avisos do próprio Asaas ficam desligados: a cobrança chega pelo e-mail da WeGrow/WhatsApp.

export type EnderecoAsaas = { postalCode?: string; address?: string; addressNumber?: string; province?: string; complement?: string };

const txt = (v: unknown) => (v == null ? '' : String(v).trim());

async function daReceita(cnpj: string): Promise<EnderecoAsaas | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const r = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${cnpj}`, { signal: controller.signal, headers: { 'User-Agent': 'WeGrow/1.0', Accept: 'application/json' } }); // sem User-Agent a BrasilAPI responde 403
    if (!r.ok) return null;
    const d = await r.json();
    const cep = txt(d.cep).replace(/\D/g, '');
    if (cep.length !== 8 || !txt(d.logradouro)) return null;
    const rua = [txt(d.descricao_tipo_de_logradouro), txt(d.logradouro)].filter(Boolean).join(' ');
    return {
      postalCode: cep, address: rua, addressNumber: txt(d.numero) || 'S/N',
      province: txt(d.bairro) || undefined, complement: txt(d.complemento) || undefined,
    };
  } catch { return null; } finally { clearTimeout(timer); }
}

function doTexto(endereco: string | null | undefined): EnderecoAsaas | null {
  const s = txt(endereco);
  const cep = s.match(/\b(\d{5})-?(\d{3})\b/);
  if (!cep) return null;
  const virgula = s.indexOf(',');
  const antesDoNumero = virgula >= 0 ? s.slice(0, virgula) : s;
  const resto = virgula >= 0 ? s.slice(virgula + 1).trim() : '';
  const numero = resto.match(/^(\d+[A-Za-z]?|S\/?N)\b/i)?.[1];
  // 'Rua X, 270 - Bairro, Cidade' → Bairro; 'Rua X, S/N, Galpão - Bairro Y CEP...' → Bairro Y
  const bairro = resto.includes(' - ') ? resto.slice(resto.indexOf(' - ') + 3).split(/,|\/| - |CEP|\|/i)[0]?.replace(/^Bairro\s+/i, '').trim() : '';
  return {
    postalCode: cep[1] + cep[2], address: antesDoNumero.replace(/CEP.*$/i, '').trim() || undefined,
    addressNumber: numero ? numero.toUpperCase() : 'S/N', province: bairro && !/CEP/i.test(bairro) ? bairro : undefined,
  };
}

/** Campos de endereço para POST/PUT /customers do Asaas ({} se não achar CEP em lugar nenhum). */
export async function enderecoParaAsaas(cnpj: string, enderecoCadastro?: string | null): Promise<EnderecoAsaas> {
  const digitos = cnpj.replace(/\D/g, '');
  return (digitos.length === 14 ? await daReceita(digitos) : null) || doTexto(enderecoCadastro) || {};
}

/** Cliente do Asaas já existente sem CEP → completa o endereço (o resto do cadastro fica). */
export async function completarEnderecoSeFaltar(
  asaas: (method: string, path: string, body?: unknown) => Promise<any>, // eslint-disable-line @typescript-eslint/no-explicit-any
  customerId: string, cnpj: string, enderecoCadastro?: string | null,
) {
  try {
    const c = await asaas('GET', `/customers/${customerId}`);
    if (txt(c.postalCode).replace(/\D/g, '').length === 8) return;
    const end = await enderecoParaAsaas(cnpj, enderecoCadastro);
    if (end.postalCode) await asaas('PUT', `/customers/${customerId}`, { ...end, notificationDisabled: true });
  } catch (err) { console.error('[enderecoAsaas] completar', err); }
}
