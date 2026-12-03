import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Política de Privacidade — WeGrow Rastreio',
  description: 'Como o app WeGrow Rastreio trata os dados do cliente e do veículo rastreado.',
};

// Página pública exigida pela Google Play e pela App Store (link na ficha da loja).
// Endereço: https://www.wegrow.app.br/meu-rastreio/privacidade
const ATUALIZADA = '29 de novembro de 2026';

function Secao({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="text-lg font-black text-white">{titulo}</h2>
      <div className="space-y-2 text-slate-300 leading-relaxed">{children}</div>
    </section>
  );
}

export default function PrivacidadeRastreioPage() {
  return (
    <main className="min-h-[100dvh] bg-[#0B1120] text-slate-200 px-5 py-10">
      <article className="max-w-2xl mx-auto space-y-7 text-[15px]">
        <header className="space-y-2">
          <p className="text-[11px] font-black uppercase tracking-widest text-sky-400">WeGrow Rastreio</p>
          <h1 className="text-3xl font-black text-white">Política de Privacidade</h1>
          <p className="text-sm text-slate-400">Atualizada em {ATUALIZADA}</p>
        </header>

        <Secao titulo="1. Quem somos">
          <p>O app <b>WeGrow Rastreio</b> é usado por clientes de empresas de rastreamento veicular (as <b>empresas de rastreamento</b>) para acompanhar os próprios veículos. O app e a plataforma são fornecidos por <b>WILLIAN DA SILVA ANADAO TECNOLOGIA DA INFORMACAO LTDA</b> (“WeGrow”), CNPJ 66.660.599/0001-06.</p>
          <p>A empresa de rastreamento que contratou o seu serviço é a <b>controladora</b> dos seus dados (ela decide o que coletar e para quê). A WeGrow é a <b>operadora</b>: guarda e processa os dados em nome dessa empresa, conforme a Lei Geral de Proteção de Dados (Lei 13.709/2018).</p>
        </Secao>

        <Secao titulo="2. Quais dados usamos">
          <ul className="list-disc pl-5 space-y-1">
            <li><b>Cadastro:</b> nome, CPF ou CNPJ, telefone e e-mail, informados pela sua empresa de rastreamento.</li>
            <li><b>Dados do veículo:</b> placa, modelo, localização, velocidade, ignição, trajetos, hodômetro e alertas, enviados pelo <b>rastreador instalado no veículo</b>.</li>
            <li><b>Uso do app:</b> data do último acesso, tipo de aparelho (ex.: “Android · Chrome”) e, se você permitir, o identificador para enviar notificações.</li>
            <li><b>Configurações que você cria:</b> cercas virtuais, limite de velocidade, lembretes de manutenção, horário de uso e PIN de bloqueio (guardado de forma cifrada).</li>
            <li><b>Pagamentos:</b> faturas e situação de pagamento. Os dados do cartão são digitados <b>somente na página do Asaas</b> (instituição de pagamento) e não passam pela WeGrow.</li>
          </ul>
          <p><b>O app não usa a localização do seu celular.</b> A localização exibida é a do veículo, vinda do rastreador.</p>
        </Secao>

        <Secao titulo="3. Para que usamos">
          <ul className="list-disc pl-5 space-y-1">
            <li>Mostrar onde está o veículo, o histórico de trajetos e os relatórios.</li>
            <li>Enviar alertas (cerca, velocidade, ignição, possível furto, manutenção, bateria).</li>
            <li>Executar comandos que você pedir, como bloquear e desbloquear o veículo.</li>
            <li>Ajudar em caso de roubo ou furto, inclusive informando a localização às autoridades quando você solicitar.</li>
            <li>Emitir cobranças, notas fiscais e o contrato do serviço.</li>
          </ul>
          <p>Não vendemos seus dados e não os usamos para publicidade.</p>
        </Secao>

        <Secao titulo="4. Com quem compartilhamos">
          <ul className="list-disc pl-5 space-y-1">
            <li><b>Sua empresa de rastreamento</b>, que presta o serviço a você.</li>
            <li><b>Fornecedores que fazem o serviço funcionar:</b> hospedagem e banco de dados (Vercel, Supabase), servidor do rastreador, envio de e-mail (Resend), notificações (Google Firebase), cobrança (Asaas) e assinatura de contrato (DocuSeal).</li>
            <li><b>Autoridades</b>, quando houver obrigação legal ou pedido seu em caso de ocorrência.</li>
            <li><b>Pessoas que você autorizar</b>, pelo link de localização ao vivo, que expira sozinho.</li>
          </ul>
        </Secao>

        <Secao titulo="5. Por quanto tempo guardamos">
          <p>As posições do veículo ficam guardadas enquanto o contrato estiver ativo, para histórico e relatórios. Depois do cancelamento, os dados são excluídos ou anonimizados, salvo o que a lei obriga a manter (por exemplo, registros fiscais e de cobrança).</p>
        </Secao>

        <Secao titulo="6. Segurança">
          <p>O acesso ao app é feito por login e senha ou link de uso único. A conexão é criptografada (HTTPS), senhas e PIN são guardados cifrados, e cada cliente só vê os próprios veículos. Você pode desconectar celulares a qualquer momento pedindo à sua empresa de rastreamento.</p>
        </Secao>

        <Secao titulo="7. Seus direitos">
          <p>Você pode pedir para confirmar, acessar, corrigir, levar para outro serviço ou excluir seus dados, e revogar consentimentos (por exemplo, desligar notificações nas configurações do app ou do celular). Faça o pedido à sua empresa de rastreamento ou à WeGrow pelo e-mail abaixo.</p>
        </Secao>

        <Secao titulo="8. Contato">
          <p>WeGrow — WILLIAN DA SILVA ANADAO TECNOLOGIA DA INFORMACAO LTDA<br />CNPJ 66.660.599/0001-06<br />E-mail: <span className="text-sky-300 select-all">contato@wegrow.app.br</span></p>
          <p className="text-sm text-slate-400">Podemos atualizar esta política. A data no topo mostra a versão em vigor.</p>
        </Secao>
      </article>
    </main>
  );
}
