import type { Metadata } from 'next';
import MeuRastreioPage from '../page';

// Endereço com a marca já no HTML (sem depender do JavaScript trocar o ícone depois):
// https://www.wegrow.app.br/meu-rastreio/steil → "Adicionar à tela inicial" sai com o logo e o nome da STEIL
// no iPhone (apple-touch-icon) e no Android (manifest).
export const metadata: Metadata = {
  title: 'STEIL Rastreamento',
  manifest: '/meu-rastreio/manifest.webmanifest?marca=steil',
  icons: {
    icon: [{ url: '/marcas/steil/icon-192.png', sizes: '192x192', type: 'image/png' }],
    apple: [{ url: '/marcas/steil/apple-touch-icon.png', sizes: '180x180' }],
  },
  appleWebApp: { capable: true, title: 'STEIL', statusBarStyle: 'black-translucent' },
};

export default function SteilPage() {
  return <MeuRastreioPage />;
}
