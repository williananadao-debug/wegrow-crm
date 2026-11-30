import { NextResponse } from 'next/server';

// Link curto para instalar o app Android de teste: /meu-rastreio/baixar/steil ou /wegrow.
// O APK é gerado pelo GitHub Actions a cada atualização e publicado na release "app-rastreio".
const MARCAS = ['steil', 'wegrow'];

export async function GET(_req: Request, { params }: { params: Promise<{ marca: string }> }) {
  const { marca } = await params;
  const m = String(marca || '').toLowerCase().replace(/\.apk$/, '');
  if (!MARCAS.includes(m)) return NextResponse.json({ error: 'App não encontrado.' }, { status: 404 });
  return NextResponse.redirect(`https://github.com/williananadao-debug/wegrow-crm/releases/download/app-rastreio/${m}.apk`, 302);
}
