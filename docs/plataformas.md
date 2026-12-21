# Plataformas

O app é um só código para macOS, Windows e Linux, mas **só o macOS (Apple Silicon) foi testado de
verdade**. Esta página separa o que foi verificado do que é suposição.

## O que foi testado

| Verificação | macOS arm64 | Windows | Linux |
| --- | --- | --- | --- |
| Testes unitários (vitest) | sim | só no CI, quando houver repositório | só no CI, quando houver repositório |
| Testes e2e com o app aberto (Playwright) | sim, no build de desenvolvimento **e** no app empacotado (`--dir`) | não | não |
| Captura real da janela (vibrancy, cantos, layout) | sim | não | não |
| Kokoro de verdade (modelo ONNX baixado) | sim, no app empacotado | não | não |
| Whisper de verdade (reconhecer a fala do Kokoro) | sim, no processo de teste (vitest), não dentro do app empacotado | não | não |
| Microfone real (captura pelo sistema) | não: os e2e usam o microfone de mentira do Chromium | não | não |
| Atalho global de verdade (tecla pressionada) | não: os e2e usam um registro falso e disparam a combinação por código | não | não |
| Instaladores (dmg, zip, nsis, AppImage, deb) | não, só o `--mac --dir` | não | não |

O CI (`.github/workflows/ci.yml`) roda tipos, lint, vitest e build nos três sistemas, mas **não**
os testes e2e nem o empacotamento. Quando o repositório for criado, vale rodar uma vez o
`npm run dist` em cada sistema e abrir o resultado à mão.

## Como cada sistema se comporta

| Tema | macOS | Windows | Linux |
| --- | --- | --- | --- |
| Ícone | Barra de menus, imagem "template" do balão com "EN" (acompanha o tema claro/escuro). Sem ícone no Dock. O clique (esquerdo ou direito) abre o menu. | Bandeja do sistema (o mesmo balão com "EN", laranja, reduzido a 16 px). O clique abre/fecha o chat e o botão direito abre o menu. | Bandeja (o balão com "EN" laranja, em 32 px), com o menu como menu de contexto do ícone: o clique abre o menu (o evento de clique nem sempre chega no Linux). **GNOME puro não mostra bandeja**: precisa da extensão "AppIndicator and KStatusNotifierItem Support". KDE, XFCE e Cinnamon funcionam sem nada. |
| Fundo translúcido | `vibrancy` "hud" com janela transparente (verificado em captura real). | `acrylic` no Windows 11 22H2 (build 22621) ou mais novo; antes disso, fundo escuro semitransparente. | Sem desfoque: fundo escuro semitransparente (depende do compositor). |
| Fundo sólido | Preferências, "Fundo sólido": desliga qualquer transparência nos três sistemas (acessibilidade e compositores ruins). | idem | idem |
| Sempre no topo | Nível "floating", visível em todos os espaços. Sobre apps em tela cheia depende do espaço; não foi forçado. | `floating`. Não aparece sobre jogos em tela cheia exclusiva. | Depende do gerenciador de janelas; no Wayland o pedido pode ser ignorado. |
| Atalho global (abre o chat e explica o texto copiado) | `Option + Command + E` (⌥⌘E) | `Ctrl + Alt + E`. Em teclados ABNT2, `Ctrl + Alt` é o mesmo que a tecla `AltGr`, então a combinação pode colidir com a digitação do `€` (`AltGr + E`): se atrapalhar, troque nas Preferências. | `Ctrl + Alt + E`. **No Wayland o sistema costuma bloquear atalhos globais de apps** (sem o portal `GlobalShortcuts`, ou com a sessão ignorando o pedido): o app avisa nas Preferências e o menu da bandeja continua funcionando. |
| Microfone (treino de pronúncia) | O sistema pede autorização na primeira vez (`NSMicrophoneUsageDescription`). Se foi negado, só em Ajustes do Sistema > Privacidade e Segurança > Microfone; o app mostra o caminho. O app não é assinado nem tem os "entitlements" do Hardened Runtime: foi testado só em desenvolvimento e no pacote sem assinatura. | Configurações > Privacidade > Microfone precisa estar ligado para apps de área de trabalho. O app lê o estado e orienta, mas o Windows não deixa pedir por ele. | Não há camada de permissão do sistema; o Chromium usa o **PulseAudio** (ou o **PipeWire** com `pipewire-pulse`, que é o padrão nas distribuições atuais). Sem nenhum dos dois, ou sem dispositivo de entrada, o painel avisa que não achou microfone. |
| Reconhecimento de fala (Whisper) | `whisper-base.en` quantizado (~80 MB), no processo principal, via `onnxruntime-node` darwin/arm64 (o mesmo do Kokoro). Baixado do Hugging Face na primeira vez que o microfone é usado. | idem, win32/x64 (não testado) | idem, linux/x64 (não testado) |
| Segredos (sessão da conta, chave e voz da Fish) | Keychain via `safeStorage` | DPAPI via `safeStorage` | libsecret/KWallet via `safeStorage`. **Sem cofre, o segredo não é guardado** e as Preferências avisam; a Fish pode vir de `FISH_API_KEY` e `FISH_VOICE_ID`. |
| Voz do sistema (último recurso) | `speechSynthesis`, depois `say` (Samantha) | `speechSynthesis`, depois PowerShell (`System.Speech`) | `speechSynthesis` costuma não ter voz em inglês; reserva em `spd-say` e `espeak-ng`. Instale um dos dois. |
| Kokoro | `onnxruntime-node` darwin/arm64 empacotado | win32/x64 | linux/x64 |
| Velocidade e repetir | Botão `0,85x` (0,5x a 1,25x) e ícone de repetir (3, 5 ou 10 vezes). O Kokoro já gera o áudio na velocidade escolhida; a Fish toca com `playbackRate`; a voz do sistema recebe o ritmo no `say -r` (macOS). | idem; na voz do sistema, `System.Speech` (`Rate`). **Não conferido no Windows.** | idem; na voz do sistema, `spd-say -r` ou `espeak-ng -s`. **Não conferido no Linux.** |

Nota: o pacote leva **só o `onnxruntime-node` do sistema e da arquitetura de destino** (o hook
`scripts/depois-de-empacotar.cjs` apaga o resto, centenas de MB). Se o alvo não tiver binário, o
empacotamento falha em vez de gerar um app sem voz.

## Achados do empacotamento no macOS

- **O nome do pacote precisa ser ASCII.** Um bundle chamado "Inglês Desktop.app" (incluindo os
  Helpers) derrubou o app na abertura com `SIGTRAP`; com o mesmo código e o nome ASCII abriu normal.
  Por isso `productName` é `Ingles Desktop` e o nome mostrado ao usuário é "Inglês Desktop"
  (`CFBundleDisplayName`, nome da janela e tooltip da bandeja).
- Sem os segredos da Apple o app sai sem assinatura (o release e `npm run pack`/`dist` passam
  `-c.mac.identity=null`), então o Gatekeeper pede confirmação na primeira abertura (veja o README).
  Assinar e notarizar exige conta de desenvolvedor da Apple; com ela, o `electron-builder.yml` já traz o
  runtime reforçado e `build/entitlements.mac.plist` (JIT, memória executável, bibliotecas nativas e microfone).
  Sem assinatura, o app não se atualiza sozinho no Mac: só avisa e leva ao download.
- `asar extract` falha no app empacotado porque o hook remove arquivos que o cabeçalho ainda lista.
  Não afeta a execução (o app roda e a suíte e2e passa).
- Os ícones da bandeja ficam fora do `asar` (`extraResources`), porque o `Tray` lê pelo caminho do
  disco.

A regra do clique fica em `src/main/clique-bandeja.ts` (testada em vitest). Abrir o menu da bandeja é
um menu nativo do sistema, que o Playwright não alcança; por isso o e2e confere os itens e os cliques
neles (`bandeja.itensVisiveis()` e `clicarItem()`), não o clique no ícone em si.

## Ganchos de teste

Com `INGLES_TESTE=1` o processo principal expõe `globalThis.__ingles` (janelas, bandeja, config,
palavras, voz, fala e o atalho: `atalho.controle` e `atalho.registro`) para os testes e2e, troca o
atalho global por um **registro falso** (nenhuma tecla de verdade é registrada no sistema; o teste
"aperta" a combinação por `registro.disparar(...)` e simula outro app com `registro.ocupar(...)`) e
passa a aceitar `INGLES_USERDATA` (pasta de dados temporária), `INGLES_COFRE` (`falso` ou
`indisponivel`) e `INGLES_ATALHO_OCUPADO=<combinação>` (faz de conta que outro app já usa essa
combinação ao abrir). Isso também vale no app empacotado, e é o que permite testar o binário de
verdade. O risco é pequeno (quem consegue definir
variáveis de ambiente do processo já executa código como o usuário), mas é uma superfície que existe;
sem `INGLES_TESTE=1` nada disso é ligado e o cofre é sempre o do sistema.

`INGLES_VOZ=falsa`, `INGLES_FALA=falsa`, `INGLES_FALA_TEXTO`, `INGLES_MODELOS`
(pasta do modelo do Kokoro) e `INGLES_MODELOS_FALA` (pasta do modelo do Whisper) valem sempre: só
trocam a voz e a fala por versões sem rede ou apontam para outra pasta de modelos. `INGLES_TUTOR=falso`
(tutor de respostas fixas, sem servidor e sem login) só vale em desenvolvimento ou com `INGLES_TESTE=1`: o app
instalado ignora, para ninguém ficar sem o servidor por engano.

`INGLES_FALA=falsa` troca o Whisper por um reconhecedor de mentira (devolve `INGLES_FALA_TEXTO` ou uma
frase fixa), não pergunta nada ao sistema sobre a permissão do microfone e liga a opção
`use-fake-device-for-media-stream` do Chromium, que entrega um bipe no lugar do microfone. Com isso o
e2e exercita a captura, a reamostragem, o IPC e a tela do microfone sem hardware e sem baixar modelo.

O teste **real** do Whisper (`tests/unit/whisper-real.test.ts`) é opcional e só roda com
`INGLES_TESTE_REAL=1` e `INGLES_MODELOS` apontando para a pasta do Kokoro; `INGLES_MODELOS_FALA` e
`INGLES_RELATORIO_REAL=<arquivo.json>` são opcionais (veja o README).

## Para fazer quando houver Windows e Linux à mão

1. Abrir o app, conferir o ícone na bandeja, o menu e o clique.
2. Ver se o acrylic (Windows 11) e o fundo escuro (Windows 10, Linux) ficam legíveis.
3. Colar a chave da Fish nas Preferências, reabrir o app e confirmar que ela continua "configurada" (e entrar na conta, fechar e reabrir: a sessão segue).
4. Pedir uma frase com a voz do Kokoro e com a do sistema (no Linux, sem `spd-say` nem `espeak-ng`).
5. Testar "Sempre no topo" sobre um app em tela cheia.
6. Apertar o atalho global de verdade (`Ctrl + Alt + E`) com um texto copiado; no Windows ABNT2, ver
   se atrapalha o `AltGr`; no Linux Wayland, ver se o aviso aparece nas Preferências.
7. Clicar no microfone, conferir o pedido de permissão, falar uma frase e ver a comparação; no Linux,
   com PulseAudio e com PipeWire.
8. No macOS, assinado (com os entitlements de `build/entitlements.mac.plist`), abrir o microfone no app
   instalado. Sem assinatura (sem runtime reforçado) o entitlement não é exigido; conferir se o macOS pergunta pelo microfone.
