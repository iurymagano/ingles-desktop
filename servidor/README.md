# Servidor do Inglês Desktop

Servidor que o app usa para login, limites de uso, tutor de IA e assinatura. A chave da IA e a chave do pagamento ficam só aqui; o app nunca as recebe. O contrato com o app está em [`docs/api-servidor.md`](../docs/api-servidor.md) e os tipos em `src/shared/api-servidor.ts`.

É um servidor [Hono](https://hono.dev) em TypeScript que roda em Node na sua máquina e publica na Vercel. Ele importa o contrato (`src/shared`) e os módulos puros do tutor (`src/main/tutor`) da pasta de cima, sem copiar.

## Rodar na sua máquina (sem nenhuma conta)

```bash
npm install                  # na raiz do projeto (o tutor da pasta de cima usa estes pacotes)
npm --prefix servidor install
npm run servidor:local       # ou, dentro de servidor/: npm run local
```

O servidor sobe em `http://127.0.0.1:8787` (porta trocável com `PORTA`). No modo local:

- o banco vive na memória e some ao parar;
- o código de login de qualquer e-mail é `000000`;
- o tutor é falso, sem chamar a Anthropic;
- o pagamento é falso: o checkout devolve uma URL local que, ao abrir, dispara o webhook (pela rota de verdade, com assinatura de verdade conferida) e a conta passa a ser assinante.

Para apontar o app para ele: `INGLES_SERVIDOR_URL=http://127.0.0.1:8787`.

Um teste rápido à mão:

```bash
B=http://127.0.0.1:8787
curl -s $B/v1/saude
curl -s -X POST $B/v1/auth/codigo -H 'content-type: application/json' -d '{"email":"eu@exemplo.com"}'
curl -s -X POST $B/v1/auth/entrar -H 'content-type: application/json' -d '{"email":"eu@exemplo.com","codigo":"000000"}'
```

Para testar a configuração com os serviços de verdade antes de publicar, copie `.env.example` para `.env` (o git ignora), preencha e rode `SERVIDOR_MODO=producao npm run local`.

## Testes

```bash
npm run servidor:test        # da raiz (ou npm test dentro de servidor/)
npm --prefix servidor run typecheck
```

Os testes cobrem as regras (limites, modelo do Fluente, carência), as rotas HTTP no modo local, o webhook com assinatura real, o adaptador do Supabase com um cliente de mentira e a migration SQL de verdade, rodada num Postgres em memória (PGlite). Nenhum teste fala com a internet nem usa chave.

## O que o servidor guarda (LGPD)

Só isto, no Supabase:

| Dado | Para quê |
|---|---|
| E-mail | Entrar e identificar a conta |
| Plano e assinatura (plano, ciclo, status, validade, id do cliente e da assinatura na Stripe) | Saber o que a pessoa pode usar |
| Contador de pedidos por dia | Aplicar o limite do plano |
| Marcas do limite de pedidos de código | Barrar abuso; guardam só um hash do e-mail e do IP e somem em 1 hora |
| Ids dos eventos de pagamento já recebidos | Não processar o mesmo aviso duas vezes |

**O texto que a pessoa manda ao tutor não é guardado**: ele passa pelo servidor, vai à Anthropic e volta. Os logs trazem só método, rota (o modelo, como `/v1/tutor/explicar`), status, tempo, plano, códigos de erro e, no login, o id interno da conta. Nunca trazem texto da pessoa, token, chave nem e-mail; um filtro mascara e-mails, tokens e chaves que escapem por engano. O cartão fica todo na Stripe.

### Apagar uma conta

`DELETE /v1/conta` (autenticada) apaga a conta da própria pessoa. Na ordem:

1. fecha as páginas de pagamento que tenham ficado abertas na Stripe e **cancela na hora** as assinaturas do cliente (sem reembolso automático; se quiser devolver o valor, faça no Dashboard da Stripe);
2. apaga o usuário no Supabase Auth, e a conta, as assinaturas e os contadores saem junto, em cascata (`on delete cascade`);
3. responde `{excluida: true}`.

Se a Stripe falhar no passo 1, **nada é apagado** e a resposta é 503; a pessoa tenta de novo. Cada passo aguenta ser repetido.

O que continua fora do servidor, de propósito: o cliente e o histórico de cobranças ficam na Stripe (obrigação fiscal). Se quiser apagar o cliente lá também, é no Dashboard, em Customers. Entrar de novo com o mesmo e-mail abre uma conta nova no Grátis, com o uso do dia zerado; isso é o preço de a exclusão ser de verdade.

Para apagar à mão (por exemplo, a pedido por e-mail): cancele a assinatura na Stripe (Dashboard > Customers) e apague o usuário no Supabase, em Authentication > Users. Apagar só no Supabase não cancela a cobrança.

## Regras que valem a pena saber

- **Limites** ficam num lugar só, `src/planos.ts`: Grátis 10 pedidos por dia; Pro 1500 por mês; Fluente 3000 por mês, com o modelo avançado nos primeiros 600 do mês e o econômico depois. Os valores são provisórios.
- **Pedido que falha por erro da IA não conta** no limite.
- **Pedir código de login:** no máximo 1 por minuto e 5 por hora, por e-mail e por IP (a conta fica no banco, então vale mesmo com várias cópias do servidor). Acima disso, 429 `muitas_tentativas`.
- **`Retry-After`:** toda resposta 429 `muitas_tentativas` traz esse cabeçalho, em segundos inteiros, para o app mostrar a espera.
- **Carência do pagamento atrasado:** com a assinatura `atrasada` (`past_due` ou `unpaid` na Stripe), o plano pago continua por 7 dias contados da **primeira** falha. Falhas seguintes não estendem o prazo. Passados os 7 dias, a conta volta ao Grátis até o pagamento normalizar; normalizado, o plano volta e a contagem zera. Na `Assinatura` de uma conta atrasada, `ateEm` é o fim da carência.
- **Cancelar** (`POST /v1/assinatura/cancelar`, ou pelo portal) marca o cancelamento para o fim do período: a assinatura vira `cancelada` com `ateEm` no futuro e o acesso segue até lá.
- **Webhook idempotente:** o servidor guarda o id de cada evento e, a cada aviso, busca a assinatura na Stripe para ler o estado real (a ordem em que os avisos chegam não importa). Se o processamento falha, responde 503 e a Stripe tenta de novo. Aviso de assinatura que não é do Inglês Desktop é ignorado com 200.
- **CORS fechado:** o app é desktop e não precisa de CORS; nenhuma origem de navegador é liberada.
- **Erros** seguem o formato `ErroServidor` do contrato, com mensagem em pt-BR pronta para a tela.

## Rotas além do contrato

Três rotas que o contrato não descreve:

- `GET /v1/saude`: responde `{ok: true, versao: "v1"}`, para conferir se o servidor está de pé.
- `GET /retorno/:tipo` (`sucesso`, `cancelado` ou `portal`): página simples para onde a Stripe devolve a pessoa depois do checkout ou do portal. Mostra "pode voltar ao app" e nada da conta.
- `GET /local/pagar/:id`: só existe no modo local; é o pagamento falso.

## Publicar (passo a passo para o Iury)

Nada abaixo foi feito por mim: criar conta, cobrar e publicar são com você. Faça nesta ordem, porque cada passo gera um valor que o seguinte pede.

### 1. Supabase

1. Crie um projeto em [supabase.com](https://supabase.com). Escolha a região de São Paulo e guarde a senha do banco.
2. Em SQL Editor, cole o conteúdo de `servidor/supabase/migrations/0001_inicial.sql` e rode. (Com a CLI do Supabase, `supabase db push` no projeto ligado faz o mesmo.) Isso cria as tabelas, liga o RLS sem políticas e cria as funções de contagem.
3. Em Authentication > Providers > Email, deixe o login por e-mail ligado e o tamanho do código em 6 dígitos.
4. **E-mail próprio:** em Project Settings > Authentication > SMTP Settings, ligue o SMTP personalizado com o seu provedor de e-mail (Resend, Postmark, SES...). O envio embutido do Supabase é limitado a poucos e-mails por hora e só serve para teste; com ele, pouca gente consegue entrar.
5. **Os dois modelos de e-mail:** em Authentication > Email Templates, edite **"Confirm signup" e "Magic Link"**. Nos dois, o corpo precisa mostrar o código com `{{ .Token }}` (por exemplo: `Seu código do Inglês Desktop: {{ .Token }}`). Quem entra pela primeira vez recebe o modelo "Confirm signup" e quem já tem conta recebe o "Magic Link"; se um dos dois ficar sem `{{ .Token }}`, uma das duas pessoas recebe um link no lugar do código e não consegue entrar.
6. Em Project Settings > API (ou API Keys), copie: a URL do projeto (`SUPABASE_URL`), a chave `anon` (`SUPABASE_ANON_KEY`) e a chave `service_role` (`SUPABASE_SERVICE_ROLE_KEY`). A `service_role` ignora o RLS e **nunca** vai para o app, para o git nem para o chat.

### 2. Stripe

Trabalhe primeiro em modo de teste (chave `sk_test_...`) e só repita tudo em modo real quando estiver tudo certo.

1. Em Product catalog, crie dois produtos: **Pro** e **Fluente**. Copie o id de cada um (`prod_...`) para `STRIPE_PRODUTO_PRO` e `STRIPE_PRODUTO_FLUENTE`. Os valores cobrados vêm do código (`PRECOS` em `src/shared/api-servidor.ts`: Pro R$ 19,90 por mês ou R$ 149 por ano; Fluente R$ 49,90 por mês ou R$ 399 por ano), em reais.
2. Em Developers > API keys, copie a chave secreta para `STRIPE_SECRET_KEY`.
3. Em Developers > Webhooks > Add endpoint, use a URL `https://SEU-DOMINIO/v1/webhooks/pagamento` (o domínio sai do passo 3) e marque estes 5 eventos:
   - `checkout.session.completed`
   - `customer.subscription.created`
   - `customer.subscription.updated`
   - `customer.subscription.deleted`
   - `invoice.payment_failed`

   Depois de criar, abra o endpoint e copie o segredo de assinatura (`whsec_...`) para `STRIPE_WEBHOOK_SECRET`. Sem ele, o servidor descarta todo aviso.
4. **Portal do cliente:** em Settings > Billing > Customer portal, ligue o portal e **salve** a configuração (sem salvar, a Stripe recusa abrir o portal). Deixe ligados o cancelamento de assinatura, a troca de cartão e o histórico de faturas.
5. Para o teste ponta a ponta com o app, use a CLI da Stripe só se quiser (`stripe listen --forward-to .../v1/webhooks/pagamento`); o modo local já cobre o fluxo sem ela.

**Limitação que você precisa conhecer (preço no checkout).** O checkout cria o preço na hora (`price_data`, ligado ao produto Pro ou Fluente), em vez de apontar para um preço pronto do catálogo. É o jeito de manter o valor num lugar só, o código, mas tem um custo: no portal do cliente, **trocar de plano só funciona para preços que estejam no catálogo e na lista do portal**. Se você quiser que a pessoa troque Pro por Fluente (ou mensal por anual) pelo portal, crie os 4 preços no catálogo com os mesmos valores de `PRECOS` e, em Customer portal > Subscriptions > "Customers can switch plans", liste os dois produtos com esses preços. Sem isso, o portal serve para trocar cartão, ver faturas e cancelar, mas não para mudar de plano. O servidor entende a troca feita no portal (o plano sai do produto cobrado). Não testei contra a Stripe real: o modo local usa uma Stripe falsa. É um ponto em aberto: a alternativa é cobrar sempre por preços do catálogo e ler os ids deles de variáveis, o que muda o contrato de variáveis.

### 3. Vercel

O servidor é empacotado por `npm run build:vercel` (esbuild) em uma função só, no formato Build Output API v3, porque precisa juntar os módulos de `src/` (fora de `servidor/`) no mesmo arquivo.

1. Importe o repositório em [vercel.com](https://vercel.com) > Add New > Project.
2. Configure o projeto:
   - **Framework Preset:** Other
   - **Root Directory:** `servidor`
   - **Include source files outside of the Root Directory in the Build Step:** ligado (em Settings > General > Root Directory). Sem isso, a Vercel não envia `src/` ao build e o empacotamento falha.
   - **Build Command:** `npm run build:vercel`
   - **Install Command:** `npm install`
   - **Output Directory:** deixe em branco (o build grava em `.vercel/output`, que a Vercel reconhece sozinha)
   - **Node.js Version:** 22.x
3. **Região:** em Settings > Functions > Function Region, escolha São Paulo (`gru1`), perto do banco. O tempo máximo da função está em 60 segundos (`maxDuration`), que é para a chamada ao tutor; confira se o seu plano da Vercel permite esse valor e, se não, baixe-o em `scripts/build-vercel.ts`.
4. **Variáveis:** em Settings > Environment Variables, cadastre no ambiente Production, uma a uma, todas as da tabela abaixo. Depois de mudar uma variável, faça um novo deploy.
5. Faça o deploy. Anote o endereço de produção, coloque-o em `URL_PUBLICA` (sem barra no fim) e use-o na URL do webhook do passo 2.3. Em seguida, faça um redeploy para a variável valer.
6. Confira com `curl https://SEU-DOMINIO/v1/saude`. Se faltar variável, a rota responde 503 `indisponivel`, e o log da Vercel diz só os **nomes** que faltam.
7. No app, aponte `INGLES_SERVIDOR_URL` (ou o endereço de produção definido no build) para o domínio.

Se o ajuste de "arquivos fora do Root Directory" não existir ou não resolver, o caminho alternativo é construir na sua máquina e enviar o resultado pronto: dentro de `servidor/`, `npm run build:vercel` e depois `vercel deploy --prebuilt --prod` (o `.vercel/output` pronto sobe sem novo build; precisa do projeto ligado com `vercel link`). Não consegui testar a publicação (não tenho conta e não publico), então o primeiro deploy é o momento de ver se o empacotamento passa na Vercel; o bundle em si é testado aqui, carregando a função gerada.

### Variáveis e onde cada uma nasce

| Variável | Obrigatória | Onde nasce | Onde vai |
|---|---|---|---|
| `ANTHROPIC_API_KEY` | sim | Console da Anthropic > API keys | Vercel |
| `IA_MODELO_ECONOMICO` | não (padrão `claude-haiku-5-5`) | você escolhe | Vercel |
| `IA_MODELO_AVANCADO` | não (padrão `claude-sonnet-5-5`) | você escolhe | Vercel |
| `SUPABASE_URL` | sim | Supabase > Project Settings > API | Vercel |
| `SUPABASE_ANON_KEY` | sim | Supabase > Project Settings > API | Vercel |
| `SUPABASE_SERVICE_ROLE_KEY` | sim | Supabase > Project Settings > API | Vercel |
| `STRIPE_SECRET_KEY` | sim | Stripe > Developers > API keys | Vercel |
| `STRIPE_WEBHOOK_SECRET` | sim | Stripe > Developers > Webhooks > o endpoint | Vercel |
| `STRIPE_PRODUTO_PRO` | sim | Stripe > Product catalog > Pro (`prod_...`) | Vercel |
| `STRIPE_PRODUTO_FLUENTE` | sim | Stripe > Product catalog > Fluente (`prod_...`) | Vercel |
| `URL_PUBLICA` | sim | o domínio do deploy, sem barra no fim | Vercel |
| `SERVIDOR_MODO`, `PORTA` | só local | você | `.env` na sua máquina; a Vercel não usa |

Todas as de produção vão só para a Vercel (e, se for testar a configuração, para o `.env` local, que o git ignora). Nenhuma delas vai para o app, para o repositório ou para um chat. O `.env.example` guarda apenas os nomes.

## Como o código está organizado

- `src/app.ts`: o app Hono, os filtros comuns (limite de corpo, log, erros) e o `Retry-After`.
- `src/rotas/`: uma pasta por área do contrato (login, conta e tutor, assinatura, e as páginas locais).
- `src/servicos/`: as regras (conta e uso, execução de um pedido ao tutor, assinaturas e webhook).
- `src/banco/`, `src/auth/`, `src/ia/`, `src/cobranca/`: cada serviço externo atrás de uma interface, com uma versão em memória (local e testes) e a de verdade (Supabase, Supabase Auth, Anthropic, Stripe).
- `src/fabrica.ts`: monta as peças do modo local ou de produção.
- `src/local.ts` e `src/vercel.ts`: as duas portas de entrada (Node na sua máquina e função da Vercel).
- `supabase/migrations/`: o SQL do banco.
- `scripts/build-vercel.ts`: o empacotamento para a Vercel.
