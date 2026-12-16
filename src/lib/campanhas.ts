// Campanhas de prospecção da WeGrow (God Mode → Campanhas).
// - A IA (Gemini, mesma chave do Max) escreve e-mail + 2 lembretes + direct do Instagram + roteiro
//   de ligação pra cada empresa, a partir do "pitch" da campanha.
// - E-mail só sai por um remetente PRÓPRIO de prospecção (CAMPANHA_FROM_EMAIL, num subdomínio
//   separado): se a prospecção gerar reclamação de spam, não derruba o domínio que manda
//   cobrança e NF. Sem essa variável, nada é enviado.
// - Toda mensagem leva link de descadastro; quem sai entra numa lista global.
import type { SupabaseClient } from '@supabase/supabase-js';

export const URL_BASE = () => process.env.NEXT_PUBLIC_APP_URL || 'https://www.wegrow.app.br';

export type Campanha = {
  id: string; nome: string; produto: string | null; pitch: string | null; assinatura: string | null;
  status: string; limite_diario: number; dias_lembrete: number[];
};
export type Contato = {
  id: string; campanha_id: string; prospect_id: string | null; empresa: string; cidade: string | null;
  segmento: string | null; contexto: string | null; site: string | null; email: string | null;
  instagram: string | null; telefone: string | null; fit: number | null; status: string; etapa: number;
  email_assunto: string | null; email_corpo: string | null; lembretes: string[]; instagram_msg: string | null;
  roteiro_ligacao: string | null; instagram_enviado_em: string | null; ultimo_envio_em: string | null;
  proximo_envio_em: string | null; envios: any[]; erro: string | null; token_saida: string;
};

const MODELOS = ['gemini-3-flash-preview', 'gemini-2.5-flash'];

async function gemini(prompt: string): Promise<string> {
  if (!process.env.GEMINI_API_KEY) throw new Error('GEMINI_API_KEY não configurada.');
  let ultimoErro = '';
  for (const model of MODELOS) {
    for (let tentativa = 0; tentativa < 2; tentativa++) {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${process.env.GEMINI_API_KEY}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.8, maxOutputTokens: 8192, responseMimeType: 'application/json' },
        }),
      });
      if (res.ok) {
        const json = await res.json();
        const texto = json?.candidates?.[0]?.content?.parts?.map((p: any) => p.text || '').join('') || '';
        if (texto) return texto;
        ultimoErro = 'resposta vazia';
      } else {
        ultimoErro = `${res.status}: ${(await res.text()).slice(0, 200)}`;
        if (res.status === 429) await new Promise(r => setTimeout(r, 2500));
        else if (res.status < 500) break;
      }
    }
  }
  throw new Error(`IA indisponível (${ultimoErro}).`);
}

export type MensagensGeradas = { email_assunto: string; email_corpo: string; lembretes: string[]; instagram_msg: string; roteiro_ligacao: string };

export async function gerarMensagens(c: Campanha, contato: Contato): Promise<MensagensGeradas> {
  const prompt = `Você é um SDR experiente da WeGrow, empresa de software de Santa Catarina. Escreva a abordagem de prospecção B2B para UMA empresa, em português do Brasil.

PRODUTO E PITCH DA CAMPANHA:
${c.produto ? `Produto: ${c.produto}\n` : ''}${c.pitch || '(sem pitch)'}

QUEM ASSINA:
${c.assinatura || 'Willian — WeGrow'}

EMPRESA ALVO:
Nome: ${contato.empresa}
Cidade: ${contato.cidade || '-'}
Segmento: ${contato.segmento || '-'}
O que sabemos: ${contato.contexto || '-'}
Site: ${contato.site || '-'}

REGRAS:
- Tom de gente da região falando com gente da região: direto, educado, sem jargão de marketing, sem exagero, sem emojis no e-mail.
- Cite algo específico da empresa (o que ela fabrica/faz, a cidade) para provar que não é disparo em massa. Nunca invente fatos que não estão acima (números, clientes, prêmios).
- Uma dor concreta que o produto resolve para esse tipo de empresa, e UM pedido simples: uma conversa de 15 minutos ou uma demonstração.
- E-mail: assunto curto (até 7 palavras, sem caixa alta, sem "!"), corpo com no máximo 110 palavras, em texto simples com parágrafos curtos, terminando com a assinatura. Não inclua link de descadastro (o sistema adiciona).
- 2 lembretes curtos (até 60 palavras cada), que fazem sentido como resposta no mesmo assunto: o 1º acrescenta um ângulo novo, o 2º é a despedida educada ("se não for o momento, sem problema").
- Instagram: mensagem de direct até 280 caracteres, informal e respeitosa, pode ter 1 emoji.
- Roteiro de ligação: abertura de 1 frase, 2 perguntas de descoberta, e como pedir a demonstração. Use tópicos curtos.

Responda SOMENTE com JSON válido neste formato:
{"email_assunto":"...","email_corpo":"...","lembretes":["...","..."],"instagram_msg":"...","roteiro_ligacao":"..."}`;
  const bruto = await gemini(prompt);
  let j: any;
  try { j = JSON.parse(bruto.replace(/^```(json)?|```$/g, '').trim()); } catch { throw new Error('A IA respondeu num formato inválido; tente de novo.'); }
  if (!j.email_assunto || !j.email_corpo) throw new Error('A IA não gerou o e-mail; tente de novo.');
  return {
    email_assunto: String(j.email_assunto).slice(0, 150),
    email_corpo: String(j.email_corpo),
    lembretes: Array.isArray(j.lembretes) ? j.lembretes.map(String).slice(0, 2) : [],
    instagram_msg: String(j.instagram_msg || ''),
    roteiro_ligacao: String(j.roteiro_ligacao || ''),
  };
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function montarHtml(texto: string, linkSaida: string) {
  const paragrafos = esc(texto).split(/\n{2,}/).map(p => `<p style="margin:0 0 14px">${p.replace(/\n/g, '<br>')}</p>`).join('');
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.55;color:#1f2937;max-width:560px">${paragrafos}<p style="margin:28px 0 0;font-size:11px;color:#9ca3af">Se preferir não receber mais mensagens da WeGrow, <a href="${linkSaida}" style="color:#9ca3af">clique aqui</a>.</p></div>`;
}

export const remetenteConfigurado = () => Boolean(process.env.RESEND_API_KEY && process.env.CAMPANHA_FROM_EMAIL);

// Envia a próxima etapa (1º e-mail ou lembrete) de um contato e agenda a seguinte.
export async function enviarProximaEtapa(db: SupabaseClient, camp: Campanha, ct: Contato): Promise<{ ok: boolean; erro?: string }> {
  if (!remetenteConfigurado()) return { ok: false, erro: 'Remetente de campanhas não configurado (CAMPANHA_FROM_EMAIL).' };
  const email = (ct.email || '').trim().toLowerCase();
  if (!email) return { ok: false, erro: 'Sem e-mail.' };

  const { data: saiu } = await db.from('wegrow_campanha_descadastros').select('email').eq('email', email).maybeSingle();
  if (saiu) {
    await db.from('wegrow_campanha_contatos').update({ status: 'descadastrou', proximo_envio_em: null, updated_at: new Date().toISOString() }).eq('id', ct.id);
    return { ok: false, erro: 'Descadastrado.' };
  }

  const etapa = ct.etapa; // 0 → 1º e-mail; 1 → lembrete 1; 2 → lembrete 2
  const texto = etapa === 0 ? ct.email_corpo : ct.lembretes?.[etapa - 1];
  if (!texto || !ct.email_assunto) return { ok: false, erro: 'Mensagem não gerada.' };
  const assunto = etapa === 0 ? ct.email_assunto : `Re: ${ct.email_assunto}`;
  const linkSaida = `${URL_BASE()}/api/campanhas/sair?t=${ct.token_saida}`;

  const { Resend } = await import('resend');
  const resend = new Resend(process.env.RESEND_API_KEY);
  const { data, error } = await resend.emails.send({
    from: process.env.CAMPANHA_FROM_EMAIL!,
    to: email,
    replyTo: process.env.CAMPANHA_REPLY_TO || undefined,
    subject: assunto,
    text: `${texto}\n\n—\nPara não receber mais mensagens da WeGrow: ${linkSaida}`,
    html: montarHtml(texto, linkSaida),
    headers: { 'List-Unsubscribe': `<${linkSaida}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
  });
  const agora = new Date();
  if (error) {
    await db.from('wegrow_campanha_contatos').update({ status: 'erro', erro: error.message, updated_at: agora.toISOString() }).eq('id', ct.id);
    return { ok: false, erro: error.message };
  }

  const novaEtapa = etapa + 1;
  const totalEtapas = 1 + Math.min(ct.lembretes?.length || 0, camp.dias_lembrete?.length || 0);
  const diasProx = camp.dias_lembrete?.[novaEtapa - 1];
  const proximo = novaEtapa < totalEtapas && diasProx ? new Date(agora.getTime() + diasProx * 86400000).toISOString() : null;
  await db.from('wegrow_campanha_contatos').update({
    status: 'enviado', etapa: novaEtapa, erro: null, ultimo_envio_em: agora.toISOString(), proximo_envio_em: proximo,
    envios: [...(ct.envios || []), { etapa: novaEtapa, em: agora.toISOString(), resend_id: data?.id || null }],
    updated_at: agora.toISOString(),
  }).eq('id', ct.id);
  return { ok: true };
}

// Roda a fila de uma campanha: respeita o limite diário (contando o que já saiu hoje).
export async function processarCampanha(db: SupabaseClient, camp: Campanha) {
  const r = { enviados: 0, erros: [] as string[] };
  const inicioDia = new Date(); inicioDia.setUTCHours(3, 0, 0, 0); // 00h de Brasília
  if (inicioDia.getTime() > Date.now()) inicioDia.setUTCDate(inicioDia.getUTCDate() - 1);
  const { count } = await db.from('wegrow_campanha_contatos').select('id', { count: 'exact', head: true })
    .eq('campanha_id', camp.id).gte('ultimo_envio_em', inicioDia.toISOString());
  let restante = camp.limite_diario - (count || 0);
  if (restante <= 0) return r;

  const { data: fila } = await db.from('wegrow_campanha_contatos').select('*')
    .eq('campanha_id', camp.id).in('status', ['aprovado', 'enviado'])
    .not('proximo_envio_em', 'is', null).lte('proximo_envio_em', new Date().toISOString())
    .order('etapa', { ascending: false }).order('proximo_envio_em').limit(restante);
  for (const ct of (fila || []) as Contato[]) {
    if (restante <= 0) break;
    const res = await enviarProximaEtapa(db, camp, ct);
    if (res.ok) { r.enviados++; restante--; } else r.erros.push(`${ct.empresa}: ${res.erro}`);
    await new Promise(ok => setTimeout(ok, 600)); // espaça os envios
  }
  return r;
}
