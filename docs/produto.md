# Do app pessoal ao produto

O Inglês Desktop começou como app pessoal, em que cada pessoa colava a própria chave da API. Por decisão do Iury, o app não tem mais chave própria da Anthropic: todo pedido ao tutor passa pelo servidor, com login na conta. Este documento lista o que é preciso para vender o app, em ordem.

## 1. Conta e planos

O app não pode levar a chave da API dentro dele: qualquer pessoa extrairia a chave do instalador. A solução é colocar um servidor no meio.

```
App  ──(token da conta)──>  Servidor do Inglês Desktop  ──(chave, só no servidor)──>  API de IA
```

O que entra:

| Parte | O que faz | Sugestão |
|---|---|---|
| Login | A pessoa entra no app com e-mail (link mágico) ou Google; o app guarda só um token no cofre do sistema | Supabase Auth ou similar |
| Servidor (API) | Recebe o pedido do app, confere o token e o plano, aplica o limite diário, chama a IA com a chave guardada nele | Função serverless (Vercel, Cloudflare Workers) |
| Banco | Contas, plano de cada uma e contagem de uso por dia | Postgres do Supabase |
| Cobrança | Assinatura mensal/anual, Pix e cartão; avisa o servidor (webhook) quando a pessoa paga ou cancela | **Stripe** (decisão do Iury em 12/12, mesmo padrão do Bora Orçar); assinatura no cartão |

Regras dos planos ficam no servidor, nunca no app (senão dá para burlar):
- Grátis: 10 explicações por dia e conversa limitada.
- Pro: ilimitado (com um teto alto para evitar abuso).

O que não muda: voz e reconhecimento de fala continuam rodando no computador da pessoa, sem custo por uso.

Mudanças no app:
- Tela de entrar/criar conta no lugar do campo "Chave da API", que não existe mais.
- Mostrar o plano e quanto falta do limite do dia; botão "Assinar o Pro" que abre a página de pagamento.
- O tutor chama só o servidor, nunca a API direto, e não há opção de usar a própria chave. Se uma versão antiga deixou uma chave no cofre, o app a apaga na primeira abertura. Para teste e desenvolvimento existe o tutor falso (`INGLES_TUTOR=falso` com `INGLES_TESTE=1`, ou em `npm run dev`), que o app instalado ignora.

## 2. Atualização automática

O caminho padrão no Electron é o `electron-updater` (já faz parte do `electron-builder` que o projeto usa):

1. A cada versão, o build gera os instaladores e um arquivo `latest*.yml` e publica tudo nas **Releases do GitHub** (ou num servidor próprio).
2. O app, ao abrir e a cada algumas horas, consulta esse arquivo. Se houver versão nova, baixa em segundo plano e instala ao fechar (ou pergunta "Reiniciar para atualizar?").
3. Um fluxo de CI (GitHub Actions) monta e publica a release quando uma tag `v*` é criada.

Limites por sistema:

| Sistema | Funciona? | O que precisa |
|---|---|---|
| macOS | Só com o app **assinado e notarizado** pela Apple; sem isso o macOS bloqueia a atualização | **Decisão do Iury em 12/12: lançar sem assinar.** O app avisa a versão nova e abre a página de download; o CI já assina sozinho se um dia houver certificado (Apple Developer, US$ 99/ano) |
| Windows | Funciona com o instalador NSIS. Sem assinatura, o SmartScreen avisa "app desconhecido" na instalação | Certificado de assinatura de código (recomendado; tem custo anual) |
| Linux | Funciona no formato AppImage; nos pacotes .deb/.rpm a atualização é pelo gerenciador de pacotes | Nada pago |

## 3. Ordem sugerida

1. Atualização automática (Windows e Linux sozinhos; Mac sem assinatura avisa e abre o download).
2. Servidor com login e limite diário, ainda sem cobrança (beta fechado com a lista de espera).
3. Cobrança do Pro.
4. Publicar a página de divulgação com a lista de espera funcionando.

## Custos fixos estimados

- Apple Developer: US$ 99/ano, só se um dia decidir assinar o app do Mac (hoje não).
- Certificado Windows: varia por emissor (pesquisar antes de comprar).
- Servidor e banco: planos gratuitos aguentam o começo.
- Taxa do meio de pagamento: em torno de 4 a 6% por cobrança (conferir na hora de escolher).
- IA: com o modelo mais barato, cerca de R$ 3 por usuário ativo por mês (estimativa; medir no beta).
