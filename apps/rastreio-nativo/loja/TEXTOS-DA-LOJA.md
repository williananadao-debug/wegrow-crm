# STEIL Rastreamento — textos e respostas para as lojas

Tudo pronto para colar no Google Play Console e no App Store Connect quando as contas forem aprovadas (D-U-N-S 580876091, nome em correção na D&B).

**Decisão do Willian (30/11/2026):** publicar pela conta da **WeGrow**, com **nome e logo da STEIL**. Para isso:
- Ter uma **autorização por escrito da STEIL** (uso da marca e publicação pela WeGrow) e anexar na ficha da Apple (App Review Information → Attachment) e guardar para o Google.
- Risco: a Apple pode recusar pela regra 4.2.6 (apps de modelo publicados por quem não é dono da marca). Se recusar, a saída é publicar na conta da própria STEIL (D-U-N-S e conta próprios) — o código é o mesmo.

## Dados básicos

| Campo | Valor |
|---|---|
| Nome do app | **STEIL Rastreamento** (Apple: até 30 caracteres) |
| Pacote / Bundle ID | `br.app.wegrow.steil` |
| Categoria | Play: **Mapas e navegação** · Apple: **Navegação** (secundária: Utilidades) |
| Classificação | Livre / 4+ |
| Preço | Gratuito (o serviço é cobrado pela central de rastreamento) |
| Política de privacidade | https://www.wegrow.app.br/meu-rastreio/privacidade |
| Desenvolvedor (aparece na loja) | WeGrow (WILLIAN DA SILVA ANADAO TECNOLOGIA DA INFORMACAO LTDA) |
| Site / suporte | https://www.wegrow.app.br · contato@wegrow.app.br |
| Ícone | `loja/icone-512-e-1024.png` (1024×1024; a Play pede 512×512, ela reduz sozinha) |
| Imagem de destaque (Play) | `loja/destaque-play-1024x500.png` |

## Subtítulo (Apple, até 30 caracteres)

Seu veículo na palma da mão

## Descrição curta (Play, até 80 caracteres)

Veja seu veículo ao vivo, receba alertas e bloqueie pelo celular.

## Descrição completa (Play e Apple)

O STEIL Rastreamento é o app dos clientes da STEIL Rastreamento Veicular. Acompanhe seu carro, moto ou frota em tempo real, de qualquer lugar.

**Localização ao vivo**
Veja no mapa onde o veículo está agora, se está andando ou parado, a velocidade, a ignição e o sinal do rastreador. Toque no veículo para ver a rua no Street View ou traçar a rota até ele.

**Trajetos e relatórios**
Reveja por onde o veículo passou em cada dia, com paradas, quilômetros rodados e velocidade máxima. Reproduza o trajeto no mapa.

**Alertas no celular**
Receba avisos de cerca virtual (entrou ou saiu de um local), excesso de velocidade, ignição ligada, uso fora do horário, bateria e possível furto.

**Bloqueio pelo app**
Bloqueie e desbloqueie o veículo com PIN de segurança, quando o rastreador tiver essa função.

**Em caso de roubo**
Botão "Fui roubado": avisa a central, aumenta a frequência das posições e gera um link de localização ao vivo para compartilhar com a polícia ou a família.

**Manutenção em dia**
Lembretes de troca de óleo, revisão, pneus, licenciamento e seguro por quilometragem ou data.

**Sua conta**
Veja e pague as mensalidades com Pix, boleto ou cartão, acesse notas fiscais e o contrato.

Para usar, é preciso ter o serviço de rastreamento contratado com a STEIL. O login (CPF ou CNPJ e senha) é enviado pela STEIL.

## Palavras-chave (Apple, até 100 caracteres)

steil,rastreador,rastreamento,veicular,gps,carro,moto,frota,bloqueio,furto

## Novidades desta versão

Primeira versão: mapa ao vivo, trajetos, cercas, alertas, bloqueio, manutenção e pagamento da mensalidade.

## Conta de teste para a revisão (Apple e Google exigem)

Criar um cliente de demonstração na STEIL com um veículo que esteja comunicando, gerar login e senha em Clientes → Acesso ao app e informar na ficha:
- Login: CPF/CNPJ do cliente demo
- Senha: a gerada
- Observação para o revisor (em inglês): "This app is for customers of STEIL, a vehicle tracking company; it is developed and published by WeGrow, STEIL's technology provider (authorization attached). Log in with the demo credentials to see a live vehicle, trips, geofences and alerts. The vehicle lock command is disabled for the demo account."

Deixar o **bloqueio desligado** no veículo demo (tem_bloqueio = não), para o revisor não mandar comando real.

## Segurança dos dados (Google Play → Data safety)

| Pergunta | Resposta |
|---|---|
| Coleta ou compartilha dados? | Sim |
| Dados criptografados em trânsito? | Sim |
| O usuário pode pedir exclusão? | Sim (pela central ou contato@wegrow.app.br) |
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
