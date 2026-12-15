// Política de privacidade do app do Rastreio, exigida pela Google Play e pela App Store (link na ficha da loja).
// Genérica (WeGrow Rastreio): /meu-rastreio/privacidade · com marca do instalador: /meu-rastreio/privacidade/<marca>.
const ATUALIZADA = '7 de dezembro de 2026';

const WEGROW = 'WILLIAN DA SILVA ANADAO TECNOLOGIA DA INFORMACAO LTDA';
const WEGROW_CNPJ = '66.660.599/0001-06';
const WEGROW_EMAIL = 'contato@wegrow.app.br';

/** Dados da empresa de rastreamento dona da marca do app (controladora dos dados). */
export type EmpresaMarca = {
  app: string; // nome do app na loja
  empresa: string; // nome da empresa de rastreamento
  razao?: string; // razão social, se diferente
  cnpj?: string;
  email?: string;
  telefone?: string;
};

export const POLITICAS_MARCA: Record<string, EmpresaMarca> = {
  steil: { app: 'STEIL Rastreamento', empresa: 'STEIL', razao: 'Ruan Pablo Steil', cnpj: '60.179.114/0001-72', email: 'steilrastreamento@gmail.com' },
};

function Secao({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="text-lg font-black text-white">{titulo}</h2>
      <div className="space-y-2 text-slate-300 leading-relaxed">{children}</div>
    </section>
  );
}

export function PoliticaPrivacidade({ marca }: { marca?: EmpresaMarca }) {
  const app = marca?.app || 'WeGrow Rastreio';
  const empresa = marca ? <b>{marca.empresa}</b> : <>sua empresa de rastreamento</>;
  return (
    <main className="min-h-[100dvh] bg-[#0B1120] text-slate-200 px-5 py-10">
      <article className="max-w-2xl mx-auto space-y-7 text-[15px]">
        <header className="space-y-2">
          <p className="text-[11px] font-black uppercase tracking-widest text-sky-400">{app}</p>
          <h1 className="text-3xl font-black text-white">Política de Privacidade</h1>
          <p className="text-sm text-slate-400">Atualizada em {ATUALIZADA}</p>
        </header>

        <Secao titulo="1. Quem somos">
          {marca ? (
            <>
              <p>O app <b>{app}</b> é o aplicativo dos clientes da <b>{marca.empresa}</b>{marca.razao && marca.razao !== marca.empresa ? <> ({marca.razao}{marca.cnpj ? `, CNPJ ${marca.cnpj}` : ''})</> : marca.cnpj ? <> (CNPJ {marca.cnpj})</> : null}, empresa de rastreamento veicular, para acompanhar os próprios veículos.</p>
              <p>A <b>{marca.empresa}</b> é a <b>controladora</b> dos seus dados (decide o que coletar e para quê). A plataforma do app é fornecida por <b>{WEGROW}</b> (“WeGrow”), CNPJ {WEGROW_CNPJ}, que atua como <b>operadora</b>: guarda e processa os dados em nome da {marca.empresa}, conforme a Lei Geral de Proteção de Dados (Lei 13.709/2018).</p>
            </>
          ) : (
            <>
              <p>O app <b>WeGrow Rastreio</b> é usado por clientes de empresas de rastreamento veicular (as <b>empresas de rastreamento</b>) para acompanhar os próprios veículos. O app e a plataforma são fornecidos por <b>{WEGROW}</b> (“WeGrow”), CNPJ {WEGROW_CNPJ}.</p>
              <p>A empresa de rastreamento que contratou o seu serviço é a <b>controladora</b> dos seus dados (ela decide o que coletar e para quê). A WeGrow é a <b>operadora</b>: guarda e processa os dados em nome dessa empresa, conforme a Lei Geral de Proteção de Dados (Lei 13.709/2018).</p>
            </>
          )}
        </Secao>

        <Secao titulo="2. Quais dados usamos">
          <ul className="list-disc pl-5 space-y-1">
            <li><b>Cadastro:</b> nome, CPF ou CNPJ, telefone e e-mail, informados por {empresa}.</li>
            <li><b>Dados do veículo:</b> placa, modelo, localização, velocidade, ignição, trajetos, hodômetro e alertas, enviados pelo <b>rastreador instalado no veículo</b>.</li>
            <li><b>Uso do app:</b> data do último acesso, tipo de aparelho (ex.: “Android · Chrome”) e, se você permitir, o identificador para enviar notificações.</li>
            <li><b>Configurações que você cria:</b> cercas virtuais, limite de velocidade, lembretes de manutenção, horário de uso e PIN de bloqueio (guardado de forma cifrada).</li>
            <li><b>Pagamentos:</b> faturas e situação de pagamento. Os dados do cartão são digitados <b>somente na página do Asaas</b> (instituição de pagamento) e não passam pelo app.</li>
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
            {marca ? (
              <li><b>WeGrow</b>, que fornece a plataforma do app, como operadora.</li>
            ) : (
              <li><b>Sua empresa de rastreamento</b>, que presta o serviço a você.</li>
            )}
            <li><b>Fornecedores que fazem o serviço funcionar:</b> hospedagem e banco de dados (Vercel, Supabase), servidor do rastreador, envio de e-mail (Resend), notificações (Google Firebase), cobrança (Asaas) e assinatura de contrato (DocuSeal).</li>
            <li><b>Autoridades</b>, quando houver obrigação legal ou pedido seu em caso de ocorrência.</li>
            <li><b>Pessoas que você autorizar</b>, pelo link de localização ao vivo, que expira sozinho.</li>
          </ul>
        </Secao>

        <Secao titulo="5. Por quanto tempo guardamos">
          <p>As posições do veículo ficam guardadas enquanto o contrato estiver ativo, para histórico e relatórios. Depois do cancelamento, os dados são excluídos ou anonimizados, salvo o que a lei obriga a manter (por exemplo, registros fiscais e de cobrança).</p>
        </Secao>

        <Secao titulo="6. Segurança">
          <p>O acesso ao app é feito por login e senha ou link de uso único. A conexão é criptografada (HTTPS), senhas e PIN são guardados cifrados, e cada cliente só vê os próprios veículos. Você pode desconectar celulares a qualquer momento pedindo a {empresa}.</p>
        </Secao>

        <Secao titulo="7. Seus direitos e exclusão de dados">
          <p>Você pode pedir para confirmar, acessar, corrigir, levar para outro serviço ou excluir seus dados e a sua conta, e revogar consentimentos (por exemplo, desligar notificações nas configurações do app ou do celular). Faça o pedido a {empresa} ou pelo e-mail <span className="text-sky-300 select-all">{marca?.email || WEGROW_EMAIL}</span>.</p>
        </Secao>

        <Secao titulo="8. Contato">
          {marca && (
            <p>
              <b>{marca.empresa}</b>{marca.razao && marca.razao !== marca.empresa ? ` — ${marca.razao}` : ''}
              {marca.cnpj && <><br />CNPJ {marca.cnpj}</>}
              {marca.email && <><br />E-mail: <span className="text-sky-300 select-all">{marca.email}</span></>}
              {marca.telefone && <><br />Telefone: {marca.telefone}</>}
            </p>
          )}
          <p>{marca ? 'Plataforma: ' : ''}WeGrow — {WEGROW}<br />CNPJ {WEGROW_CNPJ}<br />E-mail: <span className="text-sky-300 select-all">{WEGROW_EMAIL}</span></p>
          <p className="text-sm text-slate-400">Podemos atualizar esta política. A data no topo mostra a versão em vigor.</p>
        </Secao>
      </article>
    </main>
  );
}
