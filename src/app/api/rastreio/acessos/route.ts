import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/acessoEmpresa';
import { usuarioRastreio } from '@/lib/rastreio';
import { notificarCliente, pushConfigurado } from '@/lib/rastreioPush';

// Celulares com acesso ao app de um cliente (titular + acessos extras). Revogar = desloga na hora
// (celular perdido, motorista que saiu da empresa).
export async function POST(req: NextRequest) {
  const db = supabaseAdmin();
  const u = await usuarioRastreio(db, req);
  if (!u) return NextResponse.json({ error: 'Sem acesso ao módulo Rastreio.' }, { status: 401 });
  const { clienteId, revogar, testePush } = await req.json().catch(() => ({}));
  const { data: c } = await db.from('rastreio_clientes').select('id').eq('id', clienteId).eq('empresa_id', u.empresaId).maybeSingle();
  if (!c) return NextResponse.json({ error: 'Cliente não encontrado.' }, { status: 404 });

  if (revogar) {
    const { error } = await db.from('rastreio_app_sessoes').update({ revogado_em: new Date().toISOString() })
      .eq('id', Number(revogar)).eq('cliente_id', c.id).is('revogado_em', null);
    if (error) return NextResponse.json({ error: 'Não foi possível revogar.' }, { status: 500 });
  }

  // Teste de notificação pelo painel: manda só para o celular escolhido (não entra na lista de alertas).
  let teste: { ok: boolean; msg: string } | null = null;
  if (testePush?.sessaoId) {
    const sessaoId = Number(testePush.sessaoId);
    const sonoro = Boolean(testePush.sonoro);
    const { data: se } = await db.from('rastreio_app_sessoes').select('id').eq('id', sessaoId).eq('cliente_id', c.id).maybeSingle();
    const { count } = se ? await db.from('rastreio_push_tokens').select('id', { count: 'exact', head: true }).eq('sessao_id', sessaoId) : { count: 0 };
    if (!pushConfigurado()) teste = { ok: false, msg: 'O servidor de notificações (Firebase) não está configurado.' };
    else if (!se) teste = { ok: false, msg: 'Celular não encontrado.' };
    else if (!count) teste = { ok: false, msg: 'Este celular não está cadastrado para notificações: o cliente precisa entrar pelo app da loja e permitir as notificações.' };
    else {
      const enviados = await notificarCliente(db, {
        clienteId: c.id, tipo: 'teste', titulo: sonoro ? '🚨 Teste de alerta sonoro' : '🔔 Teste de notificação',
        corpo: 'Se você está vendo isto, as notificações do rastreamento estão funcionando neste celular.', teste: { sessaoId, sonoro },
      });
      teste = enviados ? { ok: true, msg: `Notificação ${sonoro ? 'sonora ' : ''}enviada. Confira no celular (com o app fechado ou minimizado).` }
        : { ok: false, msg: 'O Google recusou o envio: o cadastro deste celular expirou. Peça para o cliente sair e entrar de novo no app.' };
    }
  }

  const [{ data: sessoes }, { data: convites }] = await Promise.all([
    db.from('rastreio_app_sessoes').select('id, nome, veiculo_ids, pode_bloquear, dispositivo, ultimo_acesso, created_at')
      .eq('cliente_id', c.id).is('revogado_em', null).gt('expira_em', new Date().toISOString()).order('ultimo_acesso', { ascending: false }).limit(50),
    db.from('rastreio_app_convites').select('id, nome, expira_em, created_at')
      .eq('cliente_id', c.id).is('usado_em', null).gt('expira_em', new Date().toISOString()).order('created_at', { ascending: false }).limit(20),
  ]);
  // Quais celulares estão cadastrados para receber notificação
  const ids = (sessoes || []).map(s => s.id);
  const { data: toks } = ids.length ? await db.from('rastreio_push_tokens').select('sessao_id, plataforma').in('sessao_id', ids) : { data: [] };
  const comPush = new Map((toks || []).map(t => [t.sessao_id as number, (t.plataforma as string) || 'celular']));
  return NextResponse.json({ sessoes: (sessoes || []).map(s => ({ ...s, push: comPush.get(s.id) ?? null })), convitesPendentes: convites || [], teste });
}
