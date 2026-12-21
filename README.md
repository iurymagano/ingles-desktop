# Inglês Desktop

Tutor de inglês para brasileiros que mora na barra de menus (macOS) ou na bandeja do sistema
(Windows e Linux). Escreva uma frase em inglês ou em português e receba:

- a frase em inglês e a tradução;
- a explicação **por trechos** (`trecho = tradução`), cada um com áudio;
- 2 ou 3 **exemplos** com tradução e áudio;
- a pronúncia, em inglês, da frase inteira ou de cada pedaço.

Qualquer trecho ou exemplo pode ser salvo na aba **Palavras**, uma lista pessoal com busca,
"Ouvir todas" e áudio por item.

Para treinar a fala:

- **Velocidade**: o botão `0,85x` muda o ritmo da voz (0,5x a 1,25x) e a pausa do "Ouvir todas".
  Fica no chat, no topo da Conversa e na aba Palavras.
- **Repetir**: o ícone de repetir toca a frase 3, 5 ou 10 vezes, com uma pausa depois de cada uma
  para você repetir em voz alta.
- **Microfone**: você fala a frase, o app transcreve no seu computador e mostra palavra por palavra o
  que saiu certo, com dicas para brasileiros. Veja "Treino de pronúncia com o microfone".
  O microfone e o repetir aparecem ao lado do áudio na frase, nos trechos e nos exemplos do chat, nas
  falas do parceiro e nos cartões "Mais natural" e "Ajuda" da Conversa e na revisão de palavras.
- **Atalho global**: copie um texto em qualquer app e aperte `Option + Command + E` (macOS) ou
  `Ctrl + Alt + E` (Windows e Linux); o chat abre e explica o que você copiou.

> Projeto pessoal. Ainda não tem repositório remoto e o app não é assinado.

## Como rodar

Precisa de Node 22.12 ou mais novo.

```bash
npm install
npm run dev        # abre o app em desenvolvimento (recarrega ao salvar)
```

Sem login o app abre e o chat mostra o botão Entrar (o tutor vai sempre pelo servidor, veja `servidor/README.md`; em desenvolvimento, `npm run servidor:local` sobe um servidor de teste com o código `000000`).
Para testar tudo **sem rede, sem conta e sem microfone**, use o tutor, a voz e a fala de teste:

```bash
INGLES_TUTOR=falso INGLES_VOZ=falsa INGLES_FALA=falsa npm run dev
```

### Variáveis (todas opcionais)

| Variável | Para quê |
| --- | --- |
| `FISH_API_KEY` e `FISH_VOICE_ID` | Voz da Fish Audio (só entra se os dois existirem). |
| `INGLES_TUTOR=falso` | Respostas fixas do tutor, sem servidor e sem login. Só vale em dev (`npm run dev`) ou com `INGLES_TESTE=1`; o app instalado ignora. Com login, o pedido vai ao servidor mesmo assim. |
| `INGLES_VOZ=falsa` | Áudio de teste, sem Kokoro, Fish nem voz do sistema. |
| `INGLES_FALA=falsa` | Reconhecimento de fala de teste, sem Whisper nem modelo, e um microfone de mentira (um bipe) no lugar do real. |
| `INGLES_FALA_TEXTO` | Com `INGLES_FALA=falsa`, o texto que o reconhecedor falso "ouve" (padrão: uma frase fixa). |
| `INGLES_MODELOS` | Pasta do modelo do Kokoro (em vez da pasta de dados do app). |
| `INGLES_MODELOS_FALA` | Pasta do modelo do Whisper (em vez da pasta de dados do app). |
| `INGLES_TESTE=1` e `INGLES_TESTE_OCULTO=1` | Só nos testes: ganchos de teste e janelas invisíveis (veja "Testes invisíveis"). |
| `INGLES_SERVIDOR_URL` | Servidor da conta em desenvolvimento (ex.: `http://localhost:8787`). `http` só vale para `localhost`. Só vale em desenvolvimento e com `INGLES_TESTE=1`: o app instalado ignora a variável e usa o endereço embutido no build. |
| `INGLES_SERVIDOR_URL_BUILD` | Só na hora do `npm run build`: endereço https do servidor que fica embutido no app. Sem ela vale um endereço de exemplo e a conta não funciona. |
| `INGLES_ATUALIZAR_MODO` | Só nos testes: força o atualizador em `completo` (baixa e reinicia) ou `so-avisar` (só mostra "Baixar a versão X"). |

Em desenvolvimento, as variáveis podem ficar num arquivo `.env` na raiz (copie o `.env.example`).
Esse arquivo é ignorado pelo git e **nunca** é lido pelo app empacotado.

## Segredos e o cofre do sistema

O app **não tem chave própria da Anthropic**: todo pedido ao tutor passa pelo servidor, com login na conta
(veja "Conta, planos e atualização"). A chave da IA fica só no servidor.

Os segredos que o app ainda guarda são a sessão da conta e, se você quiser a voz da Fish Audio, a chave e o
código da voz (**Preferências**, pelo menu da bandeja ou `Cmd/Ctrl + ,`). Eles ficam no `safeStorage` do
Electron, que usa o cofre do sistema (Keychain no macOS, DPAPI no Windows, libsecret/KWallet no Linux), e
**nunca** voltam para a tela: o app só mostra "configurada" ou "não configurada".

- Os segredos só existem no processo principal. A janela do chat conversa com ele por IPC e nunca os vê.
- Eles não são gravados no repositório, no pacote, em logs nem em texto puro no disco.
- Se a Fish vem da variável de ambiente (`FISH_API_KEY` ou `FISH_VOICE_ID`), as Preferências mostram
  "configurada pela variável de ambiente" e não oferecem "Remover": a variável tem prioridade sobre o que
  foi salvo e só sai tirando-a do ambiente.
- **Linux sem cofre de senhas** (sem GNOME Keyring/KWallet): o app **não** guarda segredo em texto puro. As
  Preferências avisam e o caminho é definir `FISH_API_KEY` e `FISH_VOICE_ID` no ambiente antes de abrir.
- Quem já tinha colado uma chave da Anthropic numa versão antiga: o app apaga essa chave do cofre na primeira
  abertura, sem mostrar o valor.

## Como usar

| O quê | Como |
| --- | --- |
| Abrir o chat | Item "Abrir chat" do menu da bandeja; no Windows, também o clique no ícone |
| Explicar o texto copiado | Copie o texto e use o atalho global: `Option + Command + E` (macOS) ou `Ctrl + Alt + E` (Windows e Linux). Sem nada copiado, o atalho só abre o chat. Dá para trocar a combinação nas Preferências |
| Velocidade da voz | Botão `0,85x` (no chat, no topo da Conversa e na aba Palavras; vale para o app todo) |
| Repetir a frase | Ícone de repetir ao lado do áudio: toca 3, 5 ou 10 vezes, com pausa para você repetir |
| Treinar a pronúncia | Botão do microfone ao lado do áudio: fale a frase e veja a comparação |
| Enviar a frase | `Enter` |
| Quebrar a linha | `Shift + Enter` |
| Fechar o chat | `Esc` ou o botão de fechar (o app continua na bandeja) |
| Preferências | `Cmd/Ctrl + ,` ou menu da bandeja |
| Modo bolinha | Botão "–" (minimizar) no cabeçalho ou item do menu da bandeja |
| Sempre no topo | Item do menu da bandeja (ligado por padrão) |

O menu da bandeja tem: **Abrir chat**, **Modo bolinha**, **Sempre no topo**, **Preferências...** e **Sair**.
Ele abre com o **clique no ícone** no macOS e no Linux. No Windows, o clique alterna o chat e o
**botão direito** abre o menu.
No modo bolinha, o chat some e uma bolinha de 56 px fica no canto inferior direito da tela; arraste
para mudar de lugar e clique para voltar ao chat.

## Abas e recursos de estudo

- **Chat** tem dois modos acima da caixa de texto: **Explicar** (tradução, trechos e exemplos) e
  **Corrigir texto** (texto corrigido, o que mudou com o porquê em português e o botão "Copiar texto
  corrigido"). Cada trecho mostra a sílaba forte em maiúsculas (por exemplo `re-SPOND`) e, quando
  vale, uma dica curta para quem fala português.
- **Conversa**: escolha um tema (Livre, Restaurante, Trabalho, Viagem) e converse em inglês com um
  parceiro que responde em até duas frases. Cada fala tem áudio e "ver tradução". Se você errar o
  inglês, aparece o card **Mais natural**; se escrever em português, o card **Ajuda** traz a frase em
  inglês e os trechos com áudio. "Nova conversa" zera tudo. Só as últimas 12 mensagens vão ao Claude.
- **Palavras**: os trechos explicados no Chat e na Ajuda da Conversa são salvos sozinhos, sem
  duplicar (maiúsculas e espaços não contam). O marcador tira a palavra e põe de volta, e as
  palavras de hoje têm um ponto laranja. Dá para desligar em Preferências, "Salvar automaticamente
  os trechos explicados".
- **Revisar (n)**, no topo de Palavras: um card por palavra, "Mostrar tradução" e então Errei,
  Difícil ou Sabia. Errei volta hoje (ou amanhã, se errar de novo no mesmo dia), Difícil em 1 dia e
  Sabia segue 1, 3, 7, 14 e 30 dias. A revisão fica no mesmo `palavras.json`; um arquivo antigo é
  migrado sem perder nada e a cópia anterior fica em `palavras.v1.json`.

O tutor falso (`INGLES_TUTOR=falso`) cobre tudo isso com respostas fixas, inclusive um erro de
inglês ("I am working here since two years."), uma pergunta em português ("Como eu digo que estou
cansado?") e a correção ("I go to school yesterday"). Com `!erro-rede` ou `!erro-chave` na
mensagem, ele devolve os erros amigáveis.

## Voz em inglês

A pronúncia é gerada no processo principal e a janela só toca o áudio. Em "Automática", a ordem é:

1. **Kokoro** (voz natural, roda no seu computador). No primeiro uso baixa o modelo (cerca de
   92 MB, do Hugging Face) para a pasta de dados do app; enquanto baixa, a fala usa a voz do sistema.
2. **Fish Audio**, se `FISH_API_KEY` e `FISH_VOICE_ID` estiverem configurados (Preferências ou ambiente).
3. **Voz do sistema** em inglês (`speechSynthesis`, com `say`, `spd-say` ou `espeak-ng` como reserva).

Nas Preferências dá para escolher uma voz fixa, o tom do Kokoro e a velocidade. Um rótulo discreto
no rodapé mostra qual voz tocou por último.

## Treino de pronúncia com o microfone

O botão do microfone grava o que você diz (até 10 segundos), reconhece a fala **no seu computador**
com o Whisper (`whisper-base.en`, quantizado, cerca de 80 MB) e compara com a frase palavra por
palavra: verde para o que saiu certo, vermelho para o que soou diferente (com o que foi ouvido),
a nota ("6 de 7") e dicas para brasileiros nos erros comuns (o "th", o "h" inicial, o "-ng" final,
a vogal extra no fim de palavra etc.). Quando o tutor já deu uma dica para o trecho (a linha laranja
"dica: ..."), o resultado não repete o que ela diz: só aparecem as dicas de outros assuntos.

- O áudio **não sai do computador** e não é gravado em disco: fica na memória até o reconhecimento.
- O modelo é baixado uma vez, na primeira vez em que você usa o microfone (cerca de 5 s numa conexão
  boa), para a pasta de dados do app. Enquanto baixa, o painel mostra o progresso.
- O microfone só liga quando você clica no botão, nunca ao abrir o app.
- O reconhecedor tem um limite: como o Whisper "corrige" o que ouve pelo contexto, uma palavra
  pronunciada errada às vezes é entendida como a certa. A nota ajuda a treinar, mas não é um exame.

Permissões e detalhes por sistema em [docs/plataformas.md](docs/plataformas.md).

## Scripts

| Comando | O que faz |
| --- | --- |
| `npm run dev` | App em desenvolvimento |
| `npm run build` | Compila main, preload e renderer em `out/` |
| `npm run typecheck` | Confere os tipos (main/preload e renderer) |
| `npm run lint` | ESLint |
| `npm test` | Testes unitários (vitest) |
| `npm run test:e2e` | Build + testes de ponta a ponta com Playwright (abre o app de verdade, **sem aparecer na tela**: veja "Testes invisíveis") |
| `npm run pack` | Gera o app do macOS numa pasta, em `release/` (sem assinatura, sem publicar) |
| `npm run dist` | Gera os instaladores do sistema em que você está (dmg/zip, nsis, AppImage/deb), sem assinatura e sem publicar |
| `node scripts/fumaca.cjs` | Teste de fumaça: abre o app empacotado em `release/` em modo oculto e confere que sobe, carrega o chat e os módulos nativos e se fecha sozinho (no Linux sem tela: `xvfb-run -a node scripts/fumaca.cjs`) |
| `node scripts/gerar-icones.mjs` | Regera os ícones em `resources/` e `build/` |

Os testes e2e usam o tutor e a voz falsos, uma pasta de dados temporária e um cofre de mentira,
então não tocam seus dados, sua chave nem a rede.

### Testes invisíveis (modo oculto)

Rodar o e2e, tirar prints ou homologar **não pode aparecer na tela nem roubar o foco** de quem está usando
o computador (nem fechar ou reiniciar o app que você usa). Por isso os testes abrem o app em **modo oculto**,
ligado por padrão no `playwright.config.ts` e no `abrirApp` (`tests/e2e/app.ts`), com `INGLES_TESTE_OCULTO=1`
(só vale junto com `INGLES_TESTE=1`):

- as janelas (chat, bolinha e Preferências) nascem fora da tela (x=-20000, y=-20000), sem moldura, e são
  mostradas com `showInactive()`, nunca `show()`/`focus()`;
- sem `alwaysOnTop`, sem `setVisibleOnAllWorkspaces`, `focusable: false`, `skipTaskbar`,
  `backgroundThrottling: false` e `paintWhenInitiallyHidden: true`;
- no macOS o app roda como "accessory" (sem ícone no Dock, sem ativar) e o ícone da bandeja não é criado;
  o menu dela continua montado, então os testes seguem clicando nos itens;
- o Chromium não "economiza" as janelas fora da tela (`disable-backgrounding-occluded-windows` e afins), então
  `page.screenshot()` e `capturePage()` saem com o conteúdo de verdade, não pretos;
- pasta de dados própria (`INGLES_USERDATA`, temporária) e sem a trava de instância única: o app de teste nunca
  esbarra no app de verdade (que pode estar aberto) e nunca o "acorda".

Como as janelas ficam fora da tela e sem "sempre no topo", os testes de posição e de nível perguntam ao app o
que ele pediu (`janelas.limites(w)` e `janelas.noTopoDe(w)`), e não ao sistema. `tests/e2e/modo-oculto.spec.ts`
garante tudo isso (fora da tela, sem foco, sem ícone, conteúdo pintado).

Prints para revisão: `INGLES_PRINTS=<pasta> npx playwright test <arquivo>` salva as capturas na pasta
(função `print()` em `tests/e2e/prints.ts`), também em modo oculto. Nada de `screencapture` nem de abrir
`npx electron .` visível para homologar: use o modo oculto. `INGLES_TESTE_OCULTO=0` mostra as janelas de
verdade, só para depurar um teste por conta própria.

Para rodar a suíte contra o app **empacotado**:

```bash
npm run pack
INGLES_EXECUTAVEL="release/mac-arm64/Ingles Desktop.app/Contents/MacOS/Ingles Desktop" npx playwright test
```

Há um teste opcional que usa o Kokoro e o Whisper de verdade: o Kokoro fala uma frase, o Whisper a
reconhece e o resultado passa pela comparação. Ele baixa o modelo do Whisper (~80 MB) e só roda assim:

```bash
INGLES_TESTE_REAL=1 INGLES_MODELOS=<pasta com o Kokoro> npx vitest run tests/unit/whisper-real.test.ts
```

`INGLES_MODELOS_FALA` guarda o Whisper numa pasta fixa (o padrão é uma pasta temporária, para medir o
download) e `INGLES_RELATORIO_REAL=<arquivo.json>` grava os tempos e a nota.

## Conta, planos e atualização

- **Conta:** quem usa o tutor entra com o e-mail (código de 6 dígitos) e todo pedido passa pelo servidor da conta
  (contrato em [docs/api-servidor.md](docs/api-servidor.md)). Não há chave própria da Anthropic no app. Tudo isso
  roda no processo principal: a tela nunca fala com a rede, e os tokens ficam no cofre do sistema (`safeStorage`),
  fora dos logs.
- **Assinar e gerenciar:** os botões abrem a página de pagamento (Stripe) no navegador. Só abre `https`
  (em desenvolvimento e nos testes, também `http` em `localhost`). Cancelar mantém o acesso até o fim do período pago.
- **Atualização automática** (`src/main/atualizar.ts`, electron-updater lendo os GitHub Releases), desligada em
  desenvolvimento, nos testes e no Linux fora do AppImage; confere ao abrir e a cada 6 horas:
  - **Windows e Linux (AppImage):** baixa sozinho. Na bandeja aparece "Baixando a versão X…" (item desligado) e, com o download pronto, "Reiniciar para atualizar (X)".
  - **Mac sem assinatura:** só avisa. Mostra "Baixar a versão X" na bandeja e no chat, e o clique abre
    `https://github.com/iurymagano/ingles-desktop/releases/latest`. O Squirrel.Mac não instala atualização de app não
    assinado. Quando o Mac passar a ser assinado, troque o modo do Mac para `completo` em `modoDaPlataforma`
    (`src/main/atualizar.ts`). O `latest-mac.yml` já sai com as duas arquiteturas (nota em "Publicar uma versão").

## Publicar uma versão

O workflow [`.github/workflows/release.yml`](.github/workflows/release.yml) monta o app para Mac (Apple Silicon e
Intel), Windows e Linux (AppImage) e sobe tudo num **rascunho** de release. Nada fica público sozinho.

1. Configure uma vez (Settings > Secrets and variables > Actions): a **variável** `INGLES_SERVIDOR_URL` com o
   endereço https do servidor da conta. Sem ela o workflow para antes de montar qualquer coisa.
2. Ajuste a versão no `package.json` (ex.: `1.0.0`), faça commit e crie a tag igual, com `v` na frente:
   `git tag v1.0.0 && git push origin v1.0.0`. Se a tag e o `package.json` divergirem, o workflow para.
3. Espere os jobs de montagem (Mac arm64, Mac Intel, Windows e Linux) e o `mac-publicar`. Cada montagem termina
   abrindo o app empacotado em modo oculto (a "fumaça"), e só depois dela os arquivos sobem para o rascunho: Windows e
   Linux sobem os próprios, e o Mac sobe junto, só se os dois Macs passarem. **Se algum job ficar vermelho, não
   publique o rascunho**: o que já subiu de outro sistema é de um app que passou na fumaça, mas a versão fica incompleta.
4. Em Releases, abra o rascunho, confira os arquivos e clique em **Publish release**. O atualizador do app só enxerga
   versões publicadas, nunca rascunhos.

**Mac sem assinatura (caminho de hoje).** Sem os segredos da Apple o workflow monta o Mac sem assinatura, sem
falhar e sem aviso. Quem baixa o dmg precisa do "Abrir mesmo assim" na primeira abertura (explicado no site).
Para assinar e notarizar, cadastre os **cinco** segredos do repositório: `CSC_LINK` (certificado Developer ID em
.p12, em base64), `CSC_KEY_PASSWORD`, `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD` e `APPLE_TEAM_ID`. Com os cinco, o
Mac sai assinado (runtime reforçado, `build/entitlements.mac.plist`) e notarizado; com menos de cinco, sai sem assinatura.

**Arm64 e Intel.** São dois jobs de Mac porque o `sharp` só instala o binário da arquitetura da máquina; o pacote
universal não sai de um job só. Os dois geram um `latest-mac.yml` com o mesmo nome, e se subissem direto o último a
terminar apagaria o outro. Por isso eles só empacotam e guardam os arquivos (depois da fumaça), e o job
`mac-publicar` junta os dois yml num só (`scripts/juntar-latest-mac.cjs`, com a lista dos quatro arquivos) e sobe
tudo para o rascunho de uma vez. O aviso de versão do Mac lê esse arquivo na release publicada mais recente.

**Windows.** O instalador sai sem assinatura: o SmartScreen avisa na primeira vez ("Mais informações" > "Executar
assim mesmo").

## Estrutura

```
src/main       processo principal: janelas, bandeja, IPC, tutor (Claude), voz, fala (Whisper), atalho global, palavras, cofre
src/preload    ponte mínima e tipada entre o main e as telas (contextIsolation ligado)
src/renderer   telas: chat (com a aba Palavras), bolinha e preferências
src/shared     tipos, canais de IPC e textos usados dos dois lados
tests/unit     vitest        tests/e2e     Playwright
docs           plataformas.md: o que cada sistema suporta e o que foi mesmo testado
```

Segurança das telas: `contextIsolation`, `sandbox`, sem `nodeIntegration`, CSP restrita
(`default-src 'none'`, sem script nem estilo inline no app empacotado), todas as mensagens de IPC
validadas com zod e todas as permissões negadas, com uma única exceção: **gravar áudio**, só para a
janela do chat e só quando você clica no microfone (câmera, notificações e o resto seguem negados).
No macOS e no Windows o sistema também pede a sua autorização.

## Instalar

O app é distribuído pelos [GitHub Releases](https://github.com/iurymagano/ingles-desktop/releases/latest).

**Mac (sem assinatura da Apple).** Na primeira vez o macOS bloqueia o app. Abra o app (ele vai avisar que não pôde
ser verificado), vá em **Ajustes do Sistema > Privacidade e Segurança**, role até **Segurança** e clique em
**Abrir mesmo assim**; confirme com **Abrir** (e a senha, se pedir). O botão fica ali por cerca de uma hora depois da
tentativa. Depois disso o app abre normalmente com duplo clique. No Mac as atualizações não são automáticas: o app
avisa "Baixar a versão X" e leva à página do download.

**Windows.** O SmartScreen pede para confirmar em "Mais informações" > "Executar assim mesmo". Atualiza sozinho.

**Linux.** Use o AppImage (`chmod +x` e execute). Atualiza sozinho.

Detalhes por sistema em [docs/plataformas.md](docs/plataformas.md).
