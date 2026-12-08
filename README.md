# Inglês Desktop

Tutor de inglês para brasileiros que mora na barra de menus (macOS) ou na bandeja do sistema
(Windows e Linux). Escreva uma frase em inglês ou em português e receba:

- a frase em inglês e a tradução;
- a explicação **por trechos** (`trecho = tradução`), cada um com áudio;
- 2 ou 3 **exemplos** com tradução e áudio;
- a pronúncia, em inglês, da frase inteira ou de cada pedaço.

Qualquer trecho ou exemplo pode ser salvo na aba **Palavras**, uma lista pessoal com busca,
"Ouvir todas" e áudio por item.

> Projeto pessoal. Ainda não tem repositório remoto e o app não é assinado.

## Como rodar

Precisa de Node 22.12 ou mais novo.

```bash
npm install
npm run dev        # abre o app em desenvolvimento (recarrega ao salvar)
```

Sem chave de API o app abre e mostra um aviso amigável, com um botão para as Preferências.
Para testar tudo **sem rede e sem chave**, use o tutor e a voz de teste:

```bash
INGLES_TUTOR=falso INGLES_VOZ=falsa npm run dev
```

### Variáveis (todas opcionais)

| Variável | Para quê |
| --- | --- |
| `ANTHROPIC_API_KEY` | Chave da API do Claude. Tem prioridade sobre a salva nas Preferências. |
| `AI_MODEL` | Modelo do tutor. Padrão: `claude-sonnet-5-5`. |
| `FISH_API_KEY` e `FISH_VOICE_ID` | Voz da Fish Audio (só entra se os dois existirem). |
| `INGLES_TUTOR=falso` | Respostas fixas, sem chamar o Claude. |
| `INGLES_VOZ=falsa` | Áudio de teste, sem Kokoro, Fish nem voz do sistema. |

Em desenvolvimento, as variáveis podem ficar num arquivo `.env` na raiz (copie o `.env.example`).
Esse arquivo é ignorado pelo git e **nunca** é lido pelo app empacotado.

## Configurar a chave com segurança

No app instalado, abra **Preferências** (pelo menu da bandeja ou `Cmd/Ctrl + ,`) e cole a chave
do Claude. Ela é guardada com o `safeStorage` do Electron, que usa o cofre do sistema
(Keychain no macOS, DPAPI no Windows, libsecret/KWallet no Linux), e **nunca** volta para a tela:
o app só mostra "configurada" ou "não configurada".

- A chave só existe no processo principal. A janela do chat conversa com ele por IPC e nunca a vê.
- Ela não é gravada no repositório, no pacote, em logs nem em texto puro no disco.
- Se a chave vem da variável de ambiente (`ANTHROPIC_API_KEY`, `FISH_API_KEY` ou `FISH_VOICE_ID`), as
  Preferências mostram "configurada pela variável de ambiente" e não oferecem "Remover": a variável
  tem prioridade sobre o que foi salvo e só sai tirando-a do ambiente.
- **Linux sem cofre de senhas** (sem GNOME Keyring/KWallet): o app **não** guarda a chave em texto
  puro. As Preferências avisam e o caminho é definir `ANTHROPIC_API_KEY` no ambiente antes de abrir.

## Como usar

| O quê | Como |
| --- | --- |
| Abrir ou fechar o chat | Atalho `Option + Espaço` (macOS) ou `Ctrl + Alt + Espaço` (Windows e Linux); no Windows, também o clique no ícone da bandeja; nos outros, o item "Abrir chat" do menu |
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

## Scripts

| Comando | O que faz |
| --- | --- |
| `npm run dev` | App em desenvolvimento |
| `npm run build` | Compila main, preload e renderer em `out/` |
| `npm run typecheck` | Confere os tipos (main/preload e renderer) |
| `npm run lint` | ESLint |
| `npm test` | Testes unitários (vitest) |
| `npm run test:e2e` | Build + testes de ponta a ponta com Playwright (abre o app de verdade) |
| `npm run pack` | Gera o app do macOS numa pasta, em `release/` |
| `npm run dist` | Gera os instaladores do sistema em que você está (dmg/zip, nsis, AppImage/deb) |
| `node scripts/gerar-icones.mjs` | Regera os ícones em `resources/` e `build/` |

Os testes e2e usam o tutor e a voz falsos, uma pasta de dados temporária e um cofre de mentira,
então não tocam seus dados, sua chave nem a rede. Para rodar a suíte contra o app **empacotado**:

```bash
npm run pack
INGLES_EXECUTAVEL="release/mac-arm64/Ingles Desktop.app/Contents/MacOS/Ingles Desktop" npx playwright test
```

Há um teste opcional que usa o Kokoro de verdade; ele só roda com `INGLES_MODELOS` apontando para uma
pasta com o modelo já baixado.

## Estrutura

```
src/main       processo principal: janelas, bandeja, IPC, tutor (Claude), voz, palavras, cofre
src/preload    ponte mínima e tipada entre o main e as telas (contextIsolation ligado)
src/renderer   telas: chat (com a aba Palavras), bolinha e preferências
src/shared     tipos, canais de IPC e textos usados dos dois lados
tests/unit     vitest        tests/e2e     Playwright
docs           plataformas.md: o que cada sistema suporta e o que foi mesmo testado
```

Segurança das telas: `contextIsolation`, `sandbox`, sem `nodeIntegration`, CSP restrita
(`default-src 'none'`, sem script nem estilo inline no app empacotado), permissões de câmera,
microfone e notificações negadas e todas as mensagens de IPC validadas com zod.

## Instalar

O app não é assinado nem notarizado. No macOS, ao abrir pela primeira vez, clique com o botão
direito no app e escolha **Abrir** (ou rode `xattr -dr com.apple.quarantine "Ingles Desktop.app"`).
No Windows, o SmartScreen pede para confirmar em "Mais informações".

Detalhes por sistema em [docs/plataformas.md](docs/plataformas.md).
