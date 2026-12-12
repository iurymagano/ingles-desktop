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
- **Código de login errado** (429 `muitas_tentativas` com `Retry-After`, até com o código certo), três limites ao mesmo tempo: o **par e-mail + IP** (5 erros em 15 minutos bloqueiam o par por 15 minutos), o **teto por e-mail** (30 erros em 1 hora, de qualquer IP, bloqueiam o e-mail por 1 hora) e o **teto por IP** (20 erros em 1 hora, somando todos os e-mails, bloqueiam o IP por 1 hora). Acertar o código e pedir um código novo (pedido aceito) zeram só o par; os dois tetos seguem até a hora passar. Sem IP conhecido o par vira "e-mail sem IP" e o teto por IP não se aplica. **Renovar sessão:** 10 tokens inválidos em 15 minutos do mesmo IP bloqueiam o IP por 15 minutos. Os valores estão em `src/planos.ts` (`LIMITE_FALHAS_ENTRAR_PAR`, `LIMITE_FALHAS_ENTRAR_EMAIL`, `LIMITE_FALHAS_ENTRAR_IP`, `LIMITE_FALHAS_RENOVAR`). A contagem fica na tabela `falhas_login`, só com hash do e-mail ou do IP. Por que o par: se só o e-mail contasse, quem soubesse o e-mail de outra pessoa a travaria digitando códigos errados de qualquer lugar; agora isso só trava o IP de quem erra. Resta o teto por e-mail: um atacante com 30 erros em 1 hora, espalhados por IPs diferentes, ainda bloqueia a pessoa por 1 hora (o bloqueio passa sozinho, e a pessoa não tem como contornar além de esperar). É o preço de impedir que o código seja adivinhado.
- **IP de quem chamou:** só atrás da Vercel (variável `VERCEL=1`, que ela mesma define) o servidor confia em `x-vercel-forwarded-for` e `x-real-ip`. Fora dela (modo local, outro host) esses cabeçalhos vêm do cliente e são ignorados: vale o endereço da conexão. Quem divide a mesma rede (escritório, universidade) divide também o limite por IP.
- **`Retry-After`:** toda resposta 429 `muitas_tentativas` traz esse cabeçalho, em segundos inteiros, para o app mostrar a espera.
- **Carência do pagamento atrasado:** com a assinatura `atrasada` (`past_due` ou `unpaid` na Stripe), o plano pago continua por 7 dias contados da **primeira** falha. Falhas seguintes não estendem o prazo. Passados os 7 dias, a conta volta ao Grátis até o pagamento normalizar; normalizado, o plano volta e a contagem zera. Na `Assinatura` de uma conta atrasada, `ateEm` é o fim da carência.
- **Cancelar** (`POST /v1/assinatura/cancelar`, ou pelo portal) marca o cancelamento para o fim do período: a assinatura vira `cancelada` com `ateEm` no futuro e o acesso segue até lá.
- **Corpo do pedido:** as rotas `/v1` aceitam até 64 KB (acima, 400). O webhook da Stripe tem teto próprio de 256 KB, checado antes de ler o corpo e de conferir a assinatura (acima, 413).
- **Webhook idempotente:** o servidor guarda o id de cada evento e, a cada aviso, busca a assinatura na Stripe para ler o estado real (a ordem em que os avisos chegam não importa). Se o processamento falha, responde 503 e a Stripe tenta de novo. Aviso de assinatura que não é do Inglês Desktop é ignorado com 200.
- **Aviso de assinatura cuja conta não existe** (`src/servicos/assinaturas.ts`): o aviso nunca fica marcado como processado (o id é esquecido), para valer se for reenviado depois. A resposta depende do caso: (1) aviso que não traz o id da nossa conta, ou assinatura que já terminou (é o que sobra depois de excluir a conta, que cancela tudo na Stripe): ignorado, 200, com `webhook_sem_conta` no log; (2) aviso de assinatura viva com menos de 15 minutos (a conta pode ainda estar sendo criada): 503, e a Stripe repete sozinha; (3) o mesmo aviso depois dos 15 minutos, com a conta ainda ausente: ignorado, 200.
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
2. Em SQL Editor, cole o conteúdo de `servidor/supabase/migrations/0001_inicial.sql` e rode; depois o de `0002_falhas_login.sql` (limite de códigos errados no login). (Com a CLI do Supabase, `supabase db push` no projeto ligado faz o mesmo.) Isso cria as tabelas, liga o RLS sem políticas e cria as funções de contagem.
3. Em Authentication > Providers > Email, deixe o login por e-mail ligado e o tamanho do código em 6 dígitos.
4. **E-mail próprio:** em Project Settings > Authentication > SMTP Settings, ligue o SMTP personalizado com o seu provedor de e-mail (Resend, Postmark, SES...). O envio embutido do Supabase é limitado a poucos e-mails por hora e só serve para teste; com ele, pouca gente consegue entrar.
5. **Os dois modelos de e-mail:** em Authentication > Email Templates, edite **"Confirm signup" e "Magic Link"**. Nos dois, o corpo precisa mostrar o código com `{{ .Token }}` (por exemplo: `Seu código do Inglês Desktop: {{ .Token }}`). Quem entra pela primeira vez recebe o modelo "Confirm signup" e quem já tem conta recebe o "Magic Link"; se um dos dois ficar sem `{{ .Token }}`, uma das duas pessoas recebe um link no lugar do código e não consegue entrar.
6. Em Project Settings > API (ou API Keys), copie: a URL do projeto (`SUPABASE_URL`), a chave `anon` (`SUPABASE_ANON_KEY`) e a chave `service_role` (`SUPABASE_SERVICE_ROLE_KEY`). A `service_role` ignora o RLS e **nunca** vai para o app, para o git nem para o chat.

### 2. Stripe

Trabalhe primeiro em modo de teste (chave `sk_test_...`) e só repita tudo em modo real quando estiver tudo certo.

1. Em Developers > API keys (modo de teste), copie a chave secreta (`sk_test_...`) para `STRIPE_SECRET_KEY`, no `.env` desta pasta (o `.env` não vai para o git).
2. **Catálogo (produtos e preços).** Na pasta `servidor/`, rode:

   ```
   npm run catalogo
   ```

   O script cria, se ainda não existirem, os produtos **Pro** e **Fluente** e os 4 preços, com os valores de `PRECOS` (`src/shared/api-servidor.ts`: Pro R$ 19,90 por mês ou R$ 149 por ano; Fluente R$ 49,90 por mês ou R$ 399 por ano, em reais). Depois mostra o que fez e as duas linhas para o ambiente:

   ```
   STRIPE_PRODUTO_PRO=ingles_desktop_pro
   STRIPE_PRODUTO_FLUENTE=ingles_desktop_fluente
   ```

   Copie as duas para o `.env` e, mais tarde, para a Vercel. Se você já criou os produtos à mão no Dashboard, ponha o id deles (`prod_...`) em `STRIPE_PRODUTO_PRO` e `STRIPE_PRODUTO_FLUENTE` **antes** de rodar: o script usa esses produtos e só cria os preços. Um id que não existe na conta é recusado (quase sempre é engano de digitação ou chave de outro modo).

   Os preços ganham uma chave de busca (`lookup_key`), e é por ela que o checkout acha o preço:

   | Plano e ciclo | `lookup_key` | Valor |
   | --- | --- | --- |
   | Pro mensal | `pro_mensal` | R$ 19,90 por mês |
   | Pro anual | `pro_anual` | R$ 149,00 por ano |
   | Fluente mensal | `fluente_mensal` | R$ 49,90 por mês |
   | Fluente anual | `fluente_anual` | R$ 399,00 por ano |

   - Pode rodar de novo quando quiser: o que já está certo não muda.
   - `npm run catalogo -- --conferir` só olha (não cria nada) e sai com erro se faltar algo ou estiver diferente.
   - Se mudar um valor em `PRECOS`, o script avisa que o preço do catálogo ficou **diferente do contrato** e não mexe. Para trocar, rode `npm run catalogo -- --atualizar`: ele cria o preço novo e passa a chave para ele. Preço na Stripe não muda de valor; o antigo continua no catálogo, para quem já assina por ele seguir pagando o que combinou.
   - A chave do modo real (`sk_live_...`) só é aceita com `--producao`. Sem isso o script recusa antes de falar com a Stripe. Quando for ao ar, rode de novo, com a chave real e `--producao`: modo de teste e modo real têm catálogos separados.
   - O servidor confere o preço a cada checkout: se a `lookup_key` não existir, ou o valor, a moeda, o intervalo ou o produto não baterem com `PRECOS`, o checkout **não abre** (a pessoa vê "indisponível"), nada é cobrado e o log diz qual preço está errado. A cura é sempre rodar o script.
3. Em Developers > Webhooks > Add endpoint, use a URL `https://SEU-DOMINIO/v1/webhooks/pagamento` (o domínio sai do passo 3) e marque estes 5 eventos:
   - `checkout.session.completed`
   - `customer.subscription.created`
   - `customer.subscription.updated`
   - `customer.subscription.deleted`
   - `invoice.payment_failed`

   Depois de criar, abra o endpoint e copie o segredo de assinatura (`whsec_...`) para `STRIPE_WEBHOOK_SECRET`. Sem ele, o servidor descarta todo aviso.
4. **Portal do cliente:** em Settings > Billing > Customer portal, ligue o portal e **salve** a configuração (sem salvar, a Stripe recusa abrir o portal). Deixe ligados o cancelamento de assinatura, a troca de cartão e o histórico de faturas.

   **Trocar de plano pelo portal** (de Pro para Fluente, ou de mensal para anual): na mesma tela, em Subscriptions, ligue a opção de os clientes trocarem de plano ("Customers can switch plans") e, na lista de produtos, adicione **Pro** e **Fluente**, cada um com os **dois preços** (mensal e anual) criados pelo script. Salve. Essa lista só aceita preços que estão no catálogo, e é por isso que o checkout passou a usar preços do catálogo em vez de criar o valor na hora. Os nomes dos campos podem variar um pouco na tela da Stripe.

   O servidor entende a troca sem fazer nada: o aviso `customer.subscription.updated` chega, o servidor lê a assinatura na Stripe e o plano e o ciclo saem do preço cobrado (não dos metadados do checkout, que a Stripe não reescreve). Se você deixar a troca desligada, o portal serve para cartão, faturas e cancelamento, e quem quiser mudar de plano precisa cancelar e assinar de novo.
5. Para o teste ponta a ponta com o app, use a CLI da Stripe só se quiser (`stripe listen --forward-to .../v1/webhooks/pagamento`); o modo local já cobre o fluxo sem ela, inclusive a troca de plano.

Nada disto foi testado contra a Stripe de verdade: os testes usam uma Stripe falsa na memória (que recusa chave de busca repetida e preço arquivado, como a real). Na primeira vez, rode o script com a chave de teste, faça uma assinatura de teste (cartão `4242 4242 4242 4242`) e troque de plano pelo portal para confirmar.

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
| `STRIPE_PRODUTO_PRO` | sim | o `npm run catalogo` mostra (padrão `ingles_desktop_pro`) | Vercel |
| `STRIPE_PRODUTO_FLUENTE` | sim | o `npm run catalogo` mostra (padrão `ingles_desktop_fluente`) | Vercel |
| `URL_PUBLICA` | sim | o domínio do deploy, sem barra no fim | Vercel |
| `ANTIABUSO_SEGREDO` | sim | você gera: `openssl rand -hex 32` | Vercel |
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
