import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { POLITICAS_MARCA } from '../../privacidade/PoliticaPrivacidade';

// Termos de uso do app com a marca do instalador (ex.: /meu-rastreio/termos/steil), para o campo
// "Termos de Serviço" da Google Play. Resumo do contrato padrão (docs/contrato-rastreio): o contrato
// assinado pelo cliente prevalece.
export const dynamicParams = false;
const ATUALIZADO = '7 de dezembro de 2026';

export function generateStaticParams() {
  return Object.keys(POLITICAS_MARCA).map((marca) => ({ marca }));
}

export async function generateMetadata({ params }: { params: Promise<{ marca: string }> }): Promise<Metadata> {
  const m = POLITICAS_MARCA[(await params).marca];
  if (!m) return {};
  return { title: `Termos de Uso — ${m.app}`, description: `Condições de uso do app ${m.app}.` };
}

function Secao({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="text-lg font-black text-white">{titulo}</h2>
      <div className="space-y-2 text-slate-300 leading-relaxed">{children}</div>
    </section>
  );
}

export default async function TermosMarcaPage({ params }: { params: Promise<{ marca: string }> }) {
  const marca = (await params).marca;
  const m = POLITICAS_MARCA[marca];
  if (!m) notFound();
  const e = m.empresa;
  return (
    <main className="min-h-[100dvh] bg-[#0B1120] text-slate-200 px-5 py-10">
      <article className="max-w-2xl mx-auto space-y-7 text-[15px]">
        <header className="space-y-2">
          <p className="text-[11px] font-black uppercase tracking-widest text-sky-400">{m.app}</p>
          <h1 className="text-3xl font-black text-white">Termos de Uso</h1>
          <p className="text-sm text-slate-400">Atualizados em {ATUALIZADO}</p>
        </header>

        <Secao titulo="1. O que é o app">
          <p>O <b>{m.app}</b> é o aplicativo dos clientes da <b>{e}</b>, empresa de rastreamento veicular. Com ele o cliente acompanha o próprio veículo: localização, trajetos, alertas, cercas virtuais, lembretes de manutenção, faturas e, quando o rastreador tiver essa função, bloqueio remoto.</p>
          <p>Para usar é preciso ter o serviço de rastreamento contratado com a {e}. O login (CPF ou CNPJ e senha) é criado pela {e}; não há cadastro dentro do app. Estes termos resumem as regras de uso do app; o <b>contrato de prestação de serviço</b> assinado com a {e} prevalece em caso de diferença.</p>
        </Secao>

        <Secao titulo="2. Autosserviço, sem central 24 horas">
          <p>O serviço é de <b>autosserviço</b>: o próprio cliente acompanha o veículo pelo app. Não há central de monitoramento 24 horas, operador acompanhando o veículo, pronta-resposta, equipe de busca ou acionamento da polícia pela {e}.</p>
          <p>Em caso de roubo ou furto, ligue imediatamente para a <b>Polícia (190)</b>, registre o boletim de ocorrência e use o app (botão “Fui roubado”) para acompanhar e compartilhar a localização com as autoridades.</p>
        </Secao>

        <Secao titulo="3. Não é seguro">
          <p>O rastreamento <b>não é seguro</b> e não garante que o veículo será encontrado ou recuperado. Não há indenização por roubo, furto, danos ou perda do veículo ou de objetos. A obrigação da {e} é manter o equipamento e a plataforma funcionando, não localizar ou recuperar o veículo.</p>
        </Secao>

        <Secao titulo="4. Limitações técnicas">
          <ul className="list-disc pl-5 space-y-1">
            <li>A localização depende de sinal de GPS e da operadora de celular, que podem faltar em garagens, subsolos, túneis, áreas rurais ou com bloqueadores de sinal. A posição é aproximada.</li>
            <li>Alertas e notificações dependem do seu celular (internet, permissão de notificações, economia de bateria desligada, app atualizado) e podem atrasar ou não chegar.</li>
            <li>O histórico detalhado de posições fica disponível por 3 meses; depois fica o resumo de cada dia.</li>
            <li>Manutenções e atualizações podem deixar o app indisponível por pouco tempo.</li>
          </ul>
        </Secao>

        <Secao titulo="5. Bloqueio remoto">
          <p>Quando instalado, o bloqueio é acionado pelo próprio cliente no app, com PIN pessoal. Por segurança, o comando é executado com o veículo parado ou em baixa velocidade e pode demorar ou não ser executado sem sinal. A decisão de bloquear e suas consequências são do cliente. Todo comando fica registrado com data, hora e origem.</p>
        </Secao>

        <Secao titulo="6. Sua conta e senha">
          <p>Guarde sua senha e o PIN de bloqueio e não os compartilhe. Você responde pelo uso do app por quem você der acesso (por exemplo, acessos extras de uma empresa). Se suspeitar de uso indevido, peça à {e} uma senha nova e a desconexão dos celulares. Após 5 tentativas erradas, o login fica bloqueado por 15 minutos.</p>
        </Secao>

        <Secao titulo="7. Pagamento e suspensão">
          <p>A mensalidade, o vencimento e a forma de pagamento estão no contrato. Os pagamentos são processados pelo Asaas; os dados do cartão não passam pelo app. Com mensalidade em atraso, o acesso ao app pode ser suspenso no prazo previsto no contrato e volta após o pagamento.</p>
        </Secao>

        <Secao titulo="8. Uso proibido">
          <p>É proibido usar o app para rastrear veículo ou pessoa sem autorização, tentar acessar dados de outros clientes, copiar ou modificar o app, ou usá-lo para fins ilegais. A {e} pode suspender o acesso em caso de uso indevido.</p>
        </Secao>

        <Secao titulo="9. Privacidade">
          <p>O tratamento dos seus dados está na <a className="text-sky-300 underline" href={`/meu-rastreio/privacidade/${marca}`}>Política de Privacidade</a>.</p>
        </Secao>

        <Secao titulo="10. Contato">
          <p>{e}{m.razao && m.razao !== e ? ` — ${m.razao}` : ''}{m.cnpj ? ` · CNPJ ${m.cnpj}` : ''}{m.email ? ` · ${m.email}` : ''}{m.telefone ? ` · ${m.telefone}` : ''}</p>
          <p>Plataforma: WeGrow — WILLIAN DA SILVA ANADAO TECNOLOGIA DA INFORMACAO LTDA · contato@wegrow.app.br</p>
          <p className="text-sm text-slate-400">Estes termos podem ser atualizados. A data no topo mostra a versão em vigor.</p>
        </Secao>
      </article>
    </main>
  );
}
