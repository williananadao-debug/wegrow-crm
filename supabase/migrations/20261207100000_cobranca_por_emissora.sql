-- Cobrança separada por emissora: cada CNPJ (Unidades) recebe o próprio Pix com a sua parte,
-- em vez do boleto único da assinatura (pedido da Demais FM a partir de jan/2027).
-- Só vale junto com nf_por_emissora. Ver separarCobrancaPorEmissora em src/lib/nfWegrow.ts.
ALTER TABLE clientes_wegrow ADD COLUMN IF NOT EXISTS cobranca_por_emissora boolean NOT NULL DEFAULT false;

UPDATE clientes_wegrow SET cobranca_por_emissora = true
 WHERE nf_por_emissora AND empresa_id IN (SELECT id FROM empresas WHERE nome = 'Demais FM');

NOTIFY pgrst, 'reload schema';
