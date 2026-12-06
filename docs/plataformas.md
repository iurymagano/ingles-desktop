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
| Instaladores (dmg, zip, nsis, AppImage, deb) | não, só o `--mac --dir` | não | não |

O CI (`.github/workflows/ci.yml`) roda tipos, lint, vitest e build nos três sistemas, mas **não**
os testes e2e nem o empacotamento. Quando o repositório for criado, vale rodar uma vez o
`npm run dist` em cada sistema e abrir o resultado à mão.

## Como cada sistema se comporta

| Tema | macOS | Windows | Linux |
| --- | --- | --- | --- |
| Ícone | Barra de menus, imagem "template" (acompanha o tema claro/escuro). Sem ícone no Dock. O clique (esquerdo ou direito) abre o menu. | Bandeja do sistema (16 px, laranja). O clique abre/fecha o chat e o botão direito abre o menu. | Bandeja, com o menu como menu de contexto do ícone: o clique abre o menu (o evento de clique nem sempre chega no Linux). **GNOME puro não mostra bandeja**: precisa da extensão "AppIndicator and KStatusNotifierItem Support". KDE, XFCE e Cinnamon funcionam sem nada. |
| Fundo translúcido | `vibrancy` "hud" com janela transparente (verificado em captura real). | `acrylic` no Windows 11 22H2 (build 22621) ou mais novo; antes disso, fundo escuro semitransparente. | Sem desfoque: fundo escuro semitransparente (depende do compositor). |
| Fundo sólido | Preferências, "Fundo sólido": desliga qualquer transparência nos três sistemas (acessibilidade e compositores ruins). | idem | idem |
| Sempre no topo | Nível "floating", visível em todos os espaços. Sobre apps em tela cheia depende do espaço; não foi forçado. | `floating`. Não aparece sobre jogos em tela cheia exclusiva. | Depende do gerenciador de janelas; no Wayland o pedido pode ser ignorado. |
| Atalho global | `Option + Espaço` | `Ctrl + Alt + Espaço` | `Ctrl + Alt + Espaço`. No Wayland, atalhos globais de apps costumam ser bloqueados; o menu da bandeja continua funcionando. |
| Chave do Claude | Keychain via `safeStorage` | DPAPI via `safeStorage` | libsecret/KWallet via `safeStorage`. **Sem cofre, a chave não é guardada** e as Preferências avisam; use `ANTHROPIC_API_KEY`. |
| Voz do sistema (último recurso) | `speechSynthesis`, depois `say` (Samantha) | `speechSynthesis`, depois PowerShell (`System.Speech`) | `speechSynthesis` costuma não ter voz em inglês; reserva em `spd-say` e `espeak-ng`. Instale um dos dois. |
| Kokoro | `onnxruntime-node` darwin/arm64 empacotado | win32/x64 | linux/x64 |

Nota: o pacote leva **só o `onnxruntime-node` do sistema e da arquitetura de destino** (o hook
`scripts/depois-de-empacotar.cjs` apaga o resto, centenas de MB). Se o alvo não tiver binário, o
empacotamento falha em vez de gerar um app sem voz.

## Achados do empacotamento no macOS

- **O nome do pacote precisa ser ASCII.** Um bundle chamado "Inglês Desktop.app" (incluindo os
  Helpers) derrubou o app na abertura com `SIGTRAP`; com o mesmo código e o nome ASCII abriu normal.
  Por isso `productName` é `Ingles Desktop` e o nome mostrado ao usuário é "Inglês Desktop"
  (`CFBundleDisplayName`, nome da janela e tooltip da bandeja).
- O app não é assinado (`identity: null`), então o Gatekeeper pede confirmação na primeira abertura
  (veja o README). Assinar e notarizar exige conta de desenvolvedor da Apple.
- `asar extract` falha no app empacotado porque o hook remove arquivos que o cabeçalho ainda lista.
  Não afeta a execução (o app roda e a suíte e2e passa).
- Os ícones da bandeja ficam fora do `asar` (`extraResources`), porque o `Tray` lê pelo caminho do
  disco.

A regra do clique fica em `src/main/clique-bandeja.ts` (testada em vitest). Abrir o menu da bandeja é
um menu nativo do sistema, que o Playwright não alcança; por isso o e2e confere os itens e os cliques
neles (`bandeja.itensVisiveis()` e `clicarItem()`), não o clique no ícone em si.

## Ganchos de teste

Com `INGLES_TESTE=1` o processo principal expõe `globalThis.__ingles` (janelas, bandeja, config,
palavras, voz) para os testes e2e, desliga o atalho global e passa a aceitar `INGLES_USERDATA`
(pasta de dados temporária) e `INGLES_COFRE` (`falso` ou `indisponivel`). Isso também vale no app
empacotado, e é o que permite testar o binário de verdade. O risco é pequeno (quem consegue definir
variáveis de ambiente do processo já executa código como o usuário), mas é uma superfície que existe;
sem `INGLES_TESTE=1` nada disso é ligado e o cofre é sempre o do sistema.

`INGLES_TUTOR=falso`, `INGLES_VOZ=falsa` e `INGLES_MODELOS` (pasta do modelo do Kokoro) valem
sempre: só trocam o tutor/voz por versões sem rede ou apontam para outra pasta de modelos.

## Para fazer quando houver Windows e Linux à mão

1. Abrir o app, conferir o ícone na bandeja, o menu e o clique.
2. Ver se o acrylic (Windows 11) e o fundo escuro (Windows 10, Linux) ficam legíveis.
3. Colar uma chave nas Preferências, reabrir o app e confirmar que ela continua "configurada".
4. Pedir uma frase com a voz do Kokoro e com a do sistema (no Linux, sem `spd-say` nem `espeak-ng`).
5. Testar "Sempre no topo" sobre um app em tela cheia.
