import type { Metadata } from 'next';
import { PoliticaPrivacidade } from './PoliticaPrivacidade';

export const metadata: Metadata = {
  title: 'Política de Privacidade — WeGrow Rastreio',
  description: 'Como o app WeGrow Rastreio trata os dados do cliente e do veículo rastreado.',
};

// Página pública exigida pela Google Play e pela App Store (link na ficha da loja).
// Endereço: https://www.wegrow.app.br/meu-rastreio/privacidade
// Apps com marca do instalador: /meu-rastreio/privacidade/<marca> (ex.: /steil).
export default function PrivacidadeRastreioPage() {
  return <PoliticaPrivacidade />;
}
