import type { Metadata, Viewport } from 'next';
import './tema.css';
import { SCRIPT_TEMA } from './temaScript';

// App do cliente final do Rastreio — página pública (login próprio por link de convite),
// instalável no celular (PWA) com manifest próprio, separado do manifest do WeGrow.
export const metadata: Metadata = {
  title: 'Meu rastreamento',
  manifest: '/meu-rastreio/manifest.webmanifest',
  appleWebApp: { capable: true, title: 'Rastreamento', statusBarStyle: 'black-translucent' },
};

export const viewport: Viewport = { themeColor: '#0B1120', width: 'device-width', initialScale: 1, viewportFit: 'cover' };

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <>
      {/* Tema claro/escuro escolhido no app, aplicado antes de desenhar a tela */}
      <script dangerouslySetInnerHTML={{ __html: SCRIPT_TEMA }} />
      {children}
    </>
  );
}
