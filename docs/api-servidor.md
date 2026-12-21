# API do servidor (v1)

Contrato entre o app e o servidor. Os tipos estão em `src/shared/api-servidor.ts`, e tanto o app quanto o servidor importam de lá. Se mudar um, mude o outro.

## Princípios

- **A chave da IA fica só no servidor.** O app nunca recebe essa chave nem a chave do meio de pagamento.
- **Quem decide é o servidor.** Plano, limite e modelo de IA são decididos lá; o que o app mostra é só informativo.
- **O app fala só com o servidor.** Ele nunca chama o Supabase nem o meio de pagamento direto. A exceção é abrir a página de pagamento no navegador.
- **Mensagens de erro em pt-BR**, prontas para aparecer na tela.
- **Não há chave própria no app.** Todo pedido ao tutor passa por este servidor, com login na conta. O app não guarda nem lê chave da Anthropic; se uma versão antiga deixou uma no cofre, o app a apaga na primeira abertura.

## Login

O login é por um código de 6 dígitos enviado ao e-mail, pelo Supabase Auth, sem senha.

1. `POST /v1/auth/codigo {email}` envia o código e responde `{enviado: true}`.
   - Para não revelar se o e-mail já tem conta, responde igual nos dois casos.
   - Limita os pedidos: no máximo 1 por minuto e 5 por hora por e-mail e por IP. Acima disso, responde 429 `muitas_tentativas`.
   - Pedido aceito (código enviado) zera a contagem de códigos errados do par e-mail + IP de quem pediu, porque o código antigo deixou de valer. Pedido recusado pelo limite acima não zera nada, e os tetos por e-mail e por IP descritos em `/entrar` também não zeram.
   - **Toda resposta 429 `muitas_tentativas` traz o cabeçalho `Retry-After`**, com os segundos até poder tentar de novo (número inteiro, no mínimo 1). O app mostra a espera e deixa o botão desligado até lá.
2. `POST /v1/auth/entrar {email, codigo}` responde `{sessao, conta}`.
   - Código errado ou vencido: 400 `codigo_invalido`.
   - Três limites de código errado valem ao mesmo tempo; estourado qualquer um, responde 429 `muitas_tentativas` com `Retry-After` (o maior prazo entre os que estão bloqueando), mesmo que o código digitado seja o certo:
     1. **Par e-mail + IP:** 5 erros em 15 minutos bloqueiam aquele par por 15 minutos. Como o IP faz parte, quem erra o e-mail de outra pessoa a partir de outro lugar não a impede de entrar do IP dela.
     2. **Só o e-mail:** 30 erros em 1 hora, vindos de qualquer IP, bloqueiam o e-mail por 1 hora.
     3. **Só o IP:** 20 erros em 1 hora, somando todos os e-mails, bloqueiam o IP por 1 hora.
   - Acertar o código zera só o par e-mail + IP; os tetos por e-mail e por IP seguem contando até a hora passar. Pedir um código novo (pedido aceito) também zera só o par. Só o código errado conta (formato inválido e falha do servidor não). Sem IP conhecido, o par vira "e-mail sem IP" (5 erros em 15 minutos) e o teto por IP não se aplica.
   - O primeiro login cria a conta no plano Grátis.
3. `POST /v1/auth/renovar {tokenRenovacao}` responde `{sessao}`. O app renova perto de `expiraEm` e quando recebe 401. Depois de 10 tokens inválidos em 15 minutos vindos do mesmo IP, esse IP fica bloqueado por 15 minutos: 429 `muitas_tentativas` com `Retry-After`. Renovação com token bom não conta.
4. `POST /v1/auth/sair` invalida o token de renovação.

No app, a sessão fica no cofre (safeStorage, a mesma criptografia dos segredos da Fish), nunca em arquivo aberto nem em log.

## Conta e limites

`GET /v1/conta` responde `Conta`.

Os limites são provisórios e ficam num lugar só, `servidor/src/planos.ts`. Serão revistos depois de medir o custo real.

| Plano | Limite diário | Teto mensal (uso justo) | Modelo |
|---|---|---|---|
| Grátis | 10 pedidos | — | econômico |
| Pro | — | 1500 pedidos | econômico |
| Fluente | — | 3000 pedidos | avançado nos primeiros 600 do mês, depois econômico |

- **O que conta como pedido:** uma chamada a explicar, conversar ou corrigir.
- **O que não conta:** pedido que falha por erro da IA (502).
- **Fuso:** o dia segue America/Sao_Paulo. O mês começa no dia 1.
- **Modelos:** as variáveis `IA_MODELO_ECONOMICO` (padrão `claude-haiku-5-5`) e `IA_MODELO_AVANCADO` (padrão `claude-sonnet-5-5`).
- **Quando estoura:** 402 `limite_atingido`, com `erro.limite = {plano, tipo: 'dia' | 'mes', uso}`. O app mostra a mensagem e o botão Assinar.

### Excluir a conta (LGPD)

`DELETE /v1/conta` (autenticada, sem corpo) responde `{excluida: true}` (`RespostaExcluirConta`).

- **Cancela na hora** a assinatura na Stripe, se houver, sem esperar o fim do período e sem reembolso automático. Também fecha uma página de pagamento que tenha ficado aberta.
- **Apaga o usuário** no login (Supabase Auth) e, em cascata, a conta, as assinaturas e os contadores de uso. O e-mail deixa de existir no servidor.
- **Se a Stripe falhar**, a conta não é apagada: a resposta é 503 `indisponivel` e a pessoa pode tentar de novo. Nesse caso nada mudou do ponto de vista dela.
- **Depois de pronto**, o token de acesso e o de renovação deixam de valer (401 `nao_autenticado`). O app apaga a sessão do cofre e volta à tela de entrada. Entrar de novo com o mesmo e-mail abre uma conta nova, no Grátis e com o uso zerado.
- A Stripe guarda por conta própria o cliente e o histórico de cobranças, por obrigação fiscal. O servidor não os apaga.

## Tutor

| Rota | Corpo | Resposta |
|---|---|---|
| `POST /v1/tutor/explicar` | `{texto}` | `{resposta: RespostaTutor, uso}` |
| `POST /v1/tutor/conversar` | `{pedido: PedidoConversa}` | `{resposta: RespostaConversa, uso}` |
| `POST /v1/tutor/corrigir` | `{texto}` | `{resposta: RespostaCorrecao, uso}` |

O servidor usa os mesmos prompts e validações do app: `montarParametros*`, `validar*` e `normalizar*` de `src/main/tutor/`. Não há cópia.

## Assinatura

- **Meio de pagamento: Stripe** (decisão do Iury, 12/12; o mesmo usado no Bora Orçar, `~/Projects/bora-orcar/src/lib/stripe.ts` e `src/app/api/stripe/`).
- `POST /v1/assinatura/checkout {plano, ciclo}` → `{url}`: Stripe Checkout Session em modo `subscription`, em BRL, com `client_reference_id` e `metadata.conta` = id da conta. O cliente Stripe fica ligado à conta (`stripe_customer_id`). O app abre a URL no navegador.
- `POST /v1/assinatura/portal` → `{url}`: portal do cliente da Stripe (trocar cartão, faturas, mudar de plano).
- `POST /v1/assinatura/cancelar` → `{assinatura}`: `cancel_at_period_end = true`. O acesso segue até `ateEm`; sem assinatura ativa: 404 `sem_assinatura`.
- `POST /v1/webhooks/pagamento`: confere `Stripe-Signature` com `STRIPE_WEBHOOK_SECRET` (`stripe.webhooks.constructEvent`, corpo cru) e descarta o que não confere.
  - Trata `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted` e `invoice.payment_failed`.
  - Busca a assinatura na Stripe antes de mudar o plano. Idempotente pelo id do evento.
  - Status Stripe → contrato: `active`/`trialing` → ativa; `past_due`/`unpaid` → atrasada; `incomplete` → pendente; `canceled`/`incomplete_expired` → cancelada.
  - Assinatura marcada para cancelar no fim do período (`cancel_at_period_end`) também vira `cancelada`, com `ateEm` no futuro. Enquanto `ateEm` não passa, o plano pago segue valendo.
- **Carência do pagamento atrasado (7 dias).** Com a assinatura `atrasada` (`past_due` ou `unpaid` na Stripe), o plano pago continua valendo por 7 dias, **contados da primeira falha**. Depois disso a conta volta ao Grátis, até o pagamento normalizar.
  - Novas tentativas de cobrança que também falham não estendem o prazo. Quando o pagamento normaliza, a conta volta ao plano e a contagem zera; uma falha nova depois disso abre outra carência de 7 dias.
  - Na `Assinatura` de uma conta atrasada, **`ateEm` é o fim da carência** (primeira falha + 7 dias), a data em que o plano volta ao Grátis. O app mostra "regularize até {ateEm}". Passada a data, `conta.plano` vem `gratis` e `assinatura.status` segue `atrasada`, para o app avisar e levar ao portal.
  - Quem está atrasado não abre um segundo checkout (400 `entrada_invalida`, a mensagem manda usar "Gerenciar assinatura"); o caminho é o portal, para trocar o cartão.
- O valor vem de `PRECOS`, e o servidor cobra o preço do **catálogo da Stripe** achado pela chave de busca (`lookup_key`): `pro_mensal`, `pro_anual`, `fluente_mensal` ou `fluente_anual`. O script `npm run catalogo`, na pasta do servidor, cria e confere os produtos e preços a partir de `PRECOS` (o produto é o das variáveis `STRIPE_PRODUTO_PRO` e `STRIPE_PRODUTO_FLUENTE`). Se o preço faltar ou estiver diferente de `PRECOS`, o checkout não abre e a resposta é 503 `indisponivel`. Como os preços estão no catálogo, o portal do cliente pode trocar de plano entre eles.
- O meio de pagamento fica atrás de uma interface (`servidor/src/cobranca/`).

## Modo local

`npm run servidor:local` sobe o servidor sem nenhuma conta externa. Ele usa:

- banco em memória;
- código de login fixo `000000`, só nesse modo;
- tutor falso (o mesmo `INGLES_TUTOR=falso` do app);
- pagamento falso: o checkout devolve uma URL local que, ao abrir, dispara o webhook de pagamento aprovado.

Os testes de ponta a ponta do app usam esse modo.

## Variáveis do servidor

Os nomes ficam em `servidor/.env.example`, sem valores:

- `ANTHROPIC_API_KEY`, `IA_MODELO_ECONOMICO`, `IA_MODELO_AVANCADO`
- `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_ANON_KEY`
- `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRODUTO_PRO`, `STRIPE_PRODUTO_FLUENTE`
- `ANTIABUSO_SEGREDO` (chave do hash de e-mail e IP nos limites anti-abuso; um valor só dela, gerado por você)
- `URL_PUBLICA` (base do servidor, usada nas URLs de retorno)

No app, a variável `INGLES_SERVIDOR_URL` troca o endereço do servidor só em desenvolvimento e no modo de teste (`INGLES_TESTE=1`); o app instalado sempre usa o endereço de produção, definido no build.
