# Apps do Rastreio — textos e respostas para as lojas

São **dois apps, mesmo código** (`apps/rastreio-nativo`, marcas em `marcas/<nome>/`). Decisão de 30/11/2026:

| App | Conta que publica | Quando |
|---|---|---|
| **WeGrow Rastreio** (genérico; a marca do instalador aparece depois do login) | **WeGrow** (D-U-N-S 580876091, nome em correção na D&B) | Assim que a correção do D-U-N-S sair |
| **STEIL Rastreamento** (nome e logo da STEIL) | **Conta da própria STEIL** (D-U-N-S e contas da STEIL; WeGrow convidada como administradora) | Quando as contas da STEIL forem aprovadas |

Publicar o app com a marca na conta do dono da marca é o que a Apple exige (regra 4.2.6) e é como as plataformas de rastreamento fazem.

## Dados básicos

| Campo | WeGrow Rastreio | STEIL Rastreamento |
|---|---|---|
| Nome do app (até 30) | WeGrow Rastreio | STEIL Rastreamento |
| Pacote / Bundle ID | `br.app.wegrow.rastreio` | `br.com.steil.rastreamento` |
| Desenvolvedor na loja | WeGrow (WILLIAN DA SILVA ANADAO TECNOLOGIA DA INFORMACAO LTDA) | STEIL |
| Ícone (1024×1024) | `marcas/wegrow/icon.png` | `marcas/steil/icon.png` |
| Imagem de destaque Play (1024×500) | `marcas/wegrow/destaque-play-1024x500.png` | `marcas/steil/destaque-play-1024x500.png` |
| Categoria | Play: Mapas e navegação · Apple: Navegação (secundária: Utilidades) | igual |
| Classificação | Livre / 4+ | igual |
| Preço | Gratuito | Gratuito |
| Política de privacidade | https://www.wegrow.app.br/meu-rastreio/privacidade | a mesma |
| Suporte | https://www.wegrow.app.br · contato@wegrow.app.br | telefone/e-mail da STEIL |

## Subtítulo (Apple, até 30 caracteres)

Seu veículo na palma da mão

## Descrição curta (Play, até 80 caracteres)

Veja seu veículo ao vivo, receba alertas e bloqueie pelo celular.

## Descrição completa (Play e Apple)

O WeGrow Rastreio é o app para quem tem o veículo rastreado por uma empresa de rastreamento parceira WeGrow (no app STEIL: "O STEIL Rastreamento é o app dos clientes da STEIL"). Acompanhe seu carro, moto ou frota em tempo real, de qualquer lugar.

**Localização ao vivo**
Veja no mapa onde o veículo está agora, se está andando ou parado, a velocidade, a ignição e o sinal do rastreador. Toque no veículo para ver a rua no Street View ou traçar a rota até ele.

**Trajetos e relatórios**
Reveja por onde o veículo passou em cada dia, com paradas, quilômetros rodados e velocidade máxima. Reproduza o trajeto no mapa.

**Alertas no celular**
Receba avisos de cerca virtual (entrou ou saiu de um local), excesso de velocidade, ignição ligada, uso fora do horário, bateria e possível furto.

**Bloqueio pelo app**
Bloqueie e desbloqueie o veículo com PIN de segurança, quando o rastreador tiver essa função.

**Em caso de roubo**
Botão "Fui roubado": registra a ocorrência, aumenta a frequência das posições e gera um link de localização ao vivo para compartilhar com a polícia ou a família.

**Manutenção em dia**
Lembretes de troca de óleo, revisão, pneus, licenciamento e seguro por quilometragem ou data.

**Sua conta**
Veja e pague as mensalidades com Pix, boleto ou cartão, acesse notas fiscais e o contrato.

Para usar, é preciso ter o serviço contratado com uma empresa de rastreamento parceira (no app STEIL: "com a STEIL"). O login (CPF ou CNPJ e senha) é enviado pela sua empresa de rastreamento.

## Palavras-chave (Apple, até 100 caracteres)

rastreador,rastreamento,veicular,gps,carro,moto,frota,bloqueio,furto,localização (no app STEIL, troque "localização" por "steil")

## Novidades desta versão

Primeira versão: mapa ao vivo, trajetos, cercas, alertas, bloqueio, manutenção e pagamento da mensalidade.

## Conta de teste para a revisão (Apple e Google exigem)

Criar um cliente de demonstração na STEIL com um veículo que esteja comunicando, gerar login e senha em Clientes → Acesso ao app e informar na ficha:
- Login: CPF/CNPJ do cliente demo
- Senha: a gerada
- Observação para o revisor (em inglês): "This app is for customers of vehicle tracking companies that use the WeGrow platform. Log in with the demo credentials to see a live vehicle, trips, geofences and alerts. The vehicle lock command is disabled for the demo account."

Deixar o **bloqueio desligado** no veículo demo (tem_bloqueio = não), para o revisor não mandar comando real.

## Segurança dos dados (Google Play → Data safety)

| Pergunta | Resposta |
|---|---|
| Coleta ou compartilha dados? | Sim |
| Dados criptografados em trânsito? | Sim |
| O usuário pode pedir exclusão? | Sim (pela empresa de rastreamento ou contato@wegrow.app.br) |
| Informações pessoais | Nome, e-mail, telefone, CPF/CNPJ (ID de usuário): coletados, funcionalidade do app e gestão da conta, **não** compartilhados para publicidade |
| Localização | **Localização aproximada e precisa do veículo**, não do celular: funcionalidade do app. Explique no campo: "localização vem do rastreador instalado no veículo" |
| Informações financeiras | Histórico de compras (faturas): gestão da conta. Dados de cartão ficam no Asaas |
| Atividade no app | Interações no app: funcionalidade |
| IDs do dispositivo | Token de notificação: funcionalidade (notificações) |

## Privacidade (Apple → App Privacy)

- **Data Linked to You:** Contact Info (name, email, phone), Identifiers (user ID), Location (precise — of the vehicle), Purchases, Usage Data. Purpose: App Functionality.
- **Tracking:** No.

## Imagens de tela (falta tirar)

Tirar no celular com o cliente demo, sem dados reais de clientes:
1. Mapa com o veículo (aba Mapa)
2. Trajeto do dia com paradas
3. Cercas
4. Alertas
5. Ajustes (manutenção)
6. Conta (fatura com Pix)

Tamanhos: Play aceita prints do celular (mín. 2, máx. 8). Apple pede iPhone 6,9" (1320×2868) ou 6,5" (1284×2778).
