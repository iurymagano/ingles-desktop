# API do servidor (v1)

Contrato entre o app e o servidor. Os tipos estão em `src/shared/api-servidor.ts`, e tanto o app quanto o servidor importam de lá. Se mudar um, mude o outro.

## Princípios

- **A chave da IA fica só no servidor.** O app nunca recebe essa chave nem a chave do meio de pagamento.
- **Quem decide é o servidor.** Plano, limite e modelo de IA são decididos lá; o que o app mostra é só informativo.
- **O app fala só com o servidor.** Ele nunca chama o Supabase nem o meio de pagamento direto. A exceção é abrir a página de pagamento no navegador.
- **Mensagens de erro em pt-BR**, prontas para aparecer na tela.
- **Modo "minha chave" continua.** Quem configurou a própria chave da Anthropic no app usa o tutor direto, sem conta e sem limite. É o caso do Iury.

## Login

O login é por um código de 6 dígitos enviado ao e-mail, pelo Supabase Auth, sem senha.

1. `POST /v1/auth/codigo {email}` envia o código e responde `{enviado: true}`.
   - Para não revelar se o e-mail já tem conta, responde igual nos dois casos.
   - Limita os pedidos: no máximo 1 por minuto e 5 por hora por e-mail e por IP. Acima disso, responde 429 `muitas_tentativas`.
2. `POST /v1/auth/entrar {email, codigo}` responde `{sessao, conta}`.
   - Código errado ou vencido: 400 `codigo_invalido`.
   - O primeiro login cria a conta no plano Grátis.
3. `POST /v1/auth/renovar {tokenRenovacao}` responde `{sessao}`. O app renova perto de `expiraEm` e quando recebe 401.
4. `POST /v1/auth/sair` invalida o token de renovação.

No app, a sessão fica no cofre (safeStorage, a mesma criptografia da chave do Claude), nunca em arquivo aberto nem em log.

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

## Tutor

| Rota | Corpo | Resposta |
|---|---|---|
| `POST /v1/tutor/explicar` | `{texto}` | `{resposta: RespostaTutor, uso}` |
| `POST /v1/tutor/conversar` | `{pedido: PedidoConversa}` | `{resposta: RespostaConversa, uso}` |
| `POST /v1/tutor/corrigir` | `{texto}` | `{resposta: RespostaCorrecao, uso}` |

O servidor usa os mesmos prompts e validações do app: `montarParametros*`, `validar*` e `normalizar*` de `src/main/tutor/`. Não há cópia.

## Assinatura

- `POST /v1/assinatura/checkout {plano, ciclo}` responde `{url}`, a página de pagamento, que o app abre no navegador.
  - **Mercado Pago:** assinatura (preapproval) com `external_reference` igual ao id da conta.
- `POST /v1/assinatura/cancelar` cancela a assinatura no meio de pagamento e responde `{assinatura}` com status `cancelada`.
  - O acesso continua até `ateEm`.
  - Sem assinatura ativa: 404 `sem_assinatura`.
- `POST /v1/webhooks/pagamento` é o aviso do meio de pagamento.
  1. Confere a assinatura do aviso (no Mercado Pago, o cabeçalho `x-signature` com o segredo do webhook) e descarta o que não confere.
  2. Busca o estado real no meio de pagamento, sem confiar no corpo do aviso.
  3. Atualiza o plano. Avisos repetidos não mudam nada.
- O meio de pagamento fica atrás de uma interface (`servidor/src/cobranca/`): Mercado Pago agora, Stripe possível depois.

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
- `MERCADOPAGO_ACCESS_TOKEN`, `MERCADOPAGO_WEBHOOK_SECRET`
- `URL_PUBLICA` (base do servidor, usada nas URLs de retorno)

No app, a variável `INGLES_SERVIDOR_URL` troca o endereço do servidor; por padrão ele usa o de produção, definido no build.
