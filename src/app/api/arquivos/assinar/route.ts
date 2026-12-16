import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

// Link temporário (10 min) para arquivos dos buckets privados. Antes, contratos e notas
// fiscais ficavam em bucket público: quem tivesse (ou adivinhasse) a URL baixava. Agora só
// sai link para quem é da empresa dona do arquivo.
export const dynamic = 'force-dynamic';

const PRIVADOS = new Set(['contratos', 'notas-fiscais', 'visitas', 'obras-arquivos']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function admin() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
}

// Aceita a URL pública antiga (.../object/public/<bucket>/<path>) ou "<bucket>/<path>".
function localizar(url: string): { bucket: string; path: string } | null {
  const m = url.match(/\/storage\/v1\/object\/(?:public|sign)\/([^/]+)\/([^?]+)/) || url.match(/^([a-z0-9-]+)\/(.+)$/);
  if (!m) return null;
  const path = decodeURIComponent(m[2]);
  if (!PRIVADOS.has(m[1]) || path.includes('..')) return null;
  return { bucket: m[1], path };
}

export async function POST(request: Request) {
  const token = request.headers.get('authorization')?.replace('Bearer ', '');
  if (!token) return NextResponse.json({ error: 'Não autenticado.' }, { status: 401 });
  const db = admin();
  const { data: { user } } = await db.auth.getUser(token);
  if (!user) return NextResponse.json({ error: 'Não autenticado.' }, { status: 401 });
  const { data: perfil } = await db.from('profiles').select('empresa_id').eq('id', user.id).single();
  if (!perfil?.empresa_id) return NextResponse.json({ error: 'Sem empresa.' }, { status: 403 });

  const { url } = await request.json().catch(() => ({ url: '' }));
  const alvo = localizar(String(url || ''));
  if (!alvo) return NextResponse.json({ error: 'Arquivo inválido.' }, { status: 400 });

  const pasta = alvo.path.split('/')[0];
  let permitido = false;
  if (UUID.test(pasta)) {
    permitido = pasta === perfil.empresa_id;
  } else if (alvo.bucket === 'contratos') {
    // Arquivos antigos ficaram na raiz do bucket, sem pasta da empresa: vale o lead que aponta pra eles.
    const { count } = await db.from('leads').select('id', { count: 'exact', head: true })
      .eq('empresa_id', perfil.empresa_id).like('foto_url', `%/contratos/${alvo.path}`);
    permitido = (count || 0) > 0;
  }
  if (!permitido) return NextResponse.json({ error: 'Sem acesso a este arquivo.' }, { status: 403 });

  const { data, error } = await db.storage.from(alvo.bucket).createSignedUrl(alvo.path, 600);
  if (error || !data) return NextResponse.json({ error: 'Arquivo não encontrado.' }, { status: 404 });
  return NextResponse.json({ url: data.signedUrl });
}
