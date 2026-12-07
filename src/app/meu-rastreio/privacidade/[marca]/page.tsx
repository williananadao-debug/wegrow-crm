import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PoliticaPrivacidade, POLITICAS_MARCA } from '../PoliticaPrivacidade';

// Política de privacidade do app com a marca do instalador (ex.: /meu-rastreio/privacidade/steil),
// usada na ficha da loja do app publicado na conta da própria empresa.
export const dynamicParams = false;

export function generateStaticParams() {
  return Object.keys(POLITICAS_MARCA).map((marca) => ({ marca }));
}

export async function generateMetadata({ params }: { params: Promise<{ marca: string }> }): Promise<Metadata> {
  const m = POLITICAS_MARCA[(await params).marca];
  if (!m) return {};
  return {
    title: `Política de Privacidade — ${m.app}`,
    description: `Como o app ${m.app} trata os dados do cliente e do veículo rastreado.`,
  };
}

export default async function PrivacidadeMarcaPage({ params }: { params: Promise<{ marca: string }> }) {
  const m = POLITICAS_MARCA[(await params).marca];
  if (!m) notFound();
  return <PoliticaPrivacidade marca={m} />;
}
