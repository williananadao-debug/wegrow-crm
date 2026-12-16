import { NextResponse } from 'next/server';
import { asaasWegrow } from '@/lib/nfWegrow';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// Transferência automática do saldo da conta Asaas da WeGrow pra conta PJ no banco.
// DESLIGADA até existirem na Vercel:
//   ASAAS_TRANSFERENCIA_AUTO=1   (interruptor)
//   ASAAS_PIX_DESTINO=<CNPJ só números>  (chave Pix CNPJ da WeGrow no banco — destino fixo)
// Regras: só Pix (TED custa R$5), só com saldo acima do mínimo, deixa reserva no Asaas
// (tarifas/estornos), no máximo 1 por dia e para antes de sair da cota de 30 Pix grátis do mês.
const SALDO_MINIMO = 200;
const RESERVA = 50;
const LIMITE_PIX_MES = 25;

const hojeBR = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);

export async function GET(request: Request) {
  if (request.headers.get('authorization') !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ erro: 'Não autorizado.' }, { status: 401 });
  }
  const destino = (process.env.ASAAS_PIX_DESTINO || '').replace(/\D/g, '');
  if (process.env.ASAAS_TRANSFERENCIA_AUTO !== '1' || !process.env.ASAAS_API_KEY) {
    return NextResponse.json({ ok: true, pulado: 'desligada' });
  }
  if (destino.length !== 14) {
    console.error('[cron/asaas-transferencia] ASAAS_PIX_DESTINO precisa ser um CNPJ (14 dígitos).');
    return NextResponse.json({ ok: false, erro: 'ASAAS_PIX_DESTINO inválido' });
  }

  try {
    const hoje = hojeBR();
    const inicioMes = hoje.slice(0, 8) + '01';
    const lista = await asaasWegrow('GET', `/transfers?dateCreated[ge]=${inicioMes}&dateCreated[le]=${hoje}&limit=100`);
    const transfers: any[] = (lista.data || []).filter((t: any) => !['CANCELLED', 'FAILED'].includes(t.status));
    const pixNoMes = transfers.filter((t: any) => (t.operationType || 'PIX') === 'PIX').length;
    if (transfers.some((t: any) => String(t.dateCreated || '').startsWith(hoje) && String(t.description || '').startsWith('WeGrow auto'))) {
      return NextResponse.json({ ok: true, pulado: 'ja_transferiu_hoje' });
    }
    if (pixNoMes >= LIMITE_PIX_MES) {
      console.warn(`[cron/asaas-transferencia] ${pixNoMes} Pix no mês — parado pra não pagar tarifa.`);
      return NextResponse.json({ ok: true, pulado: 'cota_pix_mes', pixNoMes });
    }

    const { balance } = await asaasWegrow('GET', '/finance/balance');
    const saldo = Number(balance || 0);
    if (saldo < SALDO_MINIMO) return NextResponse.json({ ok: true, pulado: 'saldo_baixo', saldo });

    const valor = Math.floor((saldo - RESERVA) * 100) / 100;
    const t = await asaasWegrow('POST', '/transfers', {
      value: valor,
      operationType: 'PIX',
      pixAddressKey: destino,
      pixAddressKeyType: 'CNPJ',
      description: `WeGrow auto ${hoje}`,
    });
    console.log('[cron/asaas-transferencia]', JSON.stringify({ valor, saldo, id: t.id, status: t.status }));
    return NextResponse.json({ ok: true, transferido: valor, saldo, id: t.id, status: t.status });
  } catch (err: any) {
    console.error('[cron/asaas-transferencia] erro:', err.message);
    return NextResponse.json({ ok: false, erro: err.message }, { status: 500 });
  }
}
