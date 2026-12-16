export type Billing = {
  empresa_id: string;
  nf_por_emissora?: boolean;
  cobranca_por_emissora?: boolean;
  valor_mensal: number;
  proximo_vencimento: string | null;
  whatsapp: string | null;
  contato: string | null;
  observacao: string | null;
  email_financeiro?: string | null;
  razao_social?: string | null;
  cnpj?: string | null;
  endereco?: string | null;
  contrato_template_id?: string | null;
  contrato_edit_url?: string | null;
  contrato_submission_id?: string | null;
  contrato_arquivo_path?: string | null;
  contrato_status?: string | null; // rascunho | gerado | enviado | assinado
  contrato_fidelidade_meses?: number | null;
  contrato_signer_nome?: string | null;
  contrato_signer_email?: string | null;
  contrato_sign_url?: string | null;
  contrato_enviado_em?: string | null;
  contrato_assinado_em?: string | null;
  cronograma_arquivo_path?: string | null;
  cronograma_status?: string | null; // rascunho | gerado | enviado | assinado
  cronograma_signer_nome?: string | null;
  cronograma_signer_email?: string | null;
  cronograma_sign_url?: string | null;
  cronograma_enviado_em?: string | null;
  cronograma_assinado_em?: string | null;
  asaas_customer_id?: string | null;
  ultima_cobranca_id?: string | null;
  ultima_cobranca_tipo?: string | null;
  ultima_cobranca_url?: string | null;
  ultima_cobranca_status?: string | null;
  ultima_cobranca_em?: string | null;
  asaas_subscription_id?: string | null;
  assinatura_status?: string | null; // ativa | cancelada
  forma_pagamento?: string | null;   // BOLETO | PIX | CREDIT_CARD | UNDEFINED
  em_atraso_desde?: string | null;
};

export type Empresa = {
  id: string;
  nome: string;
  cnpj?: string;
  plano: string;
  status: string;
  modulos: Record<string, any>;
  created_at: string;
  total_usuarios?: number;
  logo_url?: string | null;
  cor_primaria?: string | null;
  canal_origem?: string | null;
  cancelado_em?: string | null;
  segmento?: string | null;
  cliente_desde?: string | null;
  parceiro_id?: string | null;
  bloqueio_cobranca_em?: string | null;
  billing: Billing | null;
};

export type AbaProps = {
  empresa: Empresa;
  token: string;
  onAtualizado: () => void;
};

export const headersAuth = (token: string) => ({ 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` });

export function diasParaVencer(d: string | null | undefined): number | null {
  if (!d) return null;
  return Math.floor((new Date(d + 'T00:00:00').getTime() - Date.now()) / 86400000);
}

export function fmtData(d: string | null | undefined): string {
  if (!d) return '—';
  return new Date(d + 'T00:00:00').toLocaleDateString('pt-BR');
}

export function proximoMes(d: string): string {
  const dt = new Date(d + 'T00:00:00');
  dt.setMonth(dt.getMonth() + 1);
  return dt.toISOString().substring(0, 10);
}

export function statusPgto(b: Billing | null): 'sem_dados' | 'ativo' | 'vencendo' | 'inadimplente' {
  if (!b || !b.proximo_vencimento) return 'sem_dados';
  const dias = diasParaVencer(b.proximo_vencimento);
  if (dias === null) return 'sem_dados';
  if (dias < 0) return 'inadimplente';
  if (dias <= 7) return 'vencendo';
  return 'ativo';
}

export const BILLING_VAZIO = (empresa_id: string): Billing => ({
  empresa_id, valor_mensal: 0, proximo_vencimento: null, whatsapp: null, contato: null, observacao: null,
});

// Estágio comercial da empresa, derivado de status + modulos.demo (sem coluna nova):
//   demo     → empresa fake de apresentação (nunca é cliente pagante)
//   teste    → status 'trial': primeiro contato / período de teste
//   cliente  → status 'ativa': fechou e está operando
//   suspensa → status 'suspensa': pausada/cancelada
export type Estagio = 'cliente' | 'teste' | 'demo' | 'suspensa';

export function estagioEmpresa(e: Pick<Empresa, 'status' | 'modulos'>): Estagio {
  if (e.modulos?.demo) return 'demo';
  if (e.status === 'suspensa') return 'suspensa';
  if (e.status === 'trial') return 'teste';
  return 'cliente';
}

export const ESTAGIO_CFG: Record<Estagio, { label: string; plural: string; cor: string; ajuda: string }> = {
  cliente:  { label: 'Cliente',   plural: 'Clientes',  cor: 'bg-green-500/20 text-green-400 border-green-500/30',     ajuda: 'Fechado e operando' },
  teste:    { label: 'Em teste',  plural: 'Em teste',  cor: 'bg-yellow-500/20 text-yellow-400 border-yellow-500/30',  ajuda: 'Primeiro contato / período de teste' },
  demo:     { label: 'Demo',      plural: 'Demos',     cor: 'bg-purple-500/10 text-purple-300 border-dashed border-purple-400/40', ajuda: 'Dado fake de apresentação' },
  suspensa: { label: 'Suspensa',  plural: 'Suspensas', cor: 'bg-red-500/20 text-red-400 border-red-500/30',           ajuda: 'Pausada ou cancelada' },
};

// Emite a NFS-e da mensalidade (conta Asaas da WeGrow) — usado logo depois de "Pagamento
// recebido" (origem pagamento_recebido: só emite se a automação estiver ligada em Notas
// fiscais) e pelo botão "Emitir NF" (manual: emite sempre). Devolve uma frase pra mostrar.
export async function emitirNfMensalidade(token: string, empresaId: string, competencia: string, origem: 'manual' | 'pagamento_recebido'): Promise<{ ok: boolean; msg: string }> {
  try {
    const res = await fetch('/api/admin/nota-fiscal', {
      method: 'POST', headers: headersAuth(token),
      body: JSON.stringify({ acao: 'emitir', empresa_id: empresaId, competencia, origem }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, msg: json.erro || 'Erro ao emitir a nota.' };
    const [a, m] = competencia.split('-');
    if (json.jaExistia) return { ok: true, msg: `Já existe nota da competência ${m}/${a} — nada foi emitido de novo.` };
    const varias = (json.quantidade || 1) > 1 ? `${json.quantidade} notas (uma por emissora)` : 'Nota';
    const avisos = json.avisos?.length ? ` Atenção: ${json.avisos.join(' · ')}` : '';
    return { ok: true, msg: `${varias} da competência ${m}/${a} enviada${(json.quantidade || 1) > 1 ? 's' : ''} ao Asaas — vai por e-mail assim que a prefeitura autorizar.${avisos}` };
  } catch (err: any) {
    return { ok: false, msg: err?.message || 'Erro de rede ao emitir a nota.' };
  }
}
