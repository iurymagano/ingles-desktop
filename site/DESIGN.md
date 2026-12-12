# Design da página de divulgação (site/)

Tipo de tela: convencer (landing). HTML e CSS estáticos, sem build, sem recurso externo.
Nome "Inglês Desktop" é provisório: buscar o texto em `index.html` (title, og:title, marca, FAQ, rodapé), `termos.html` e `privacidade.html`.

## Ideia
O produto vive no canto da tela, ao lado do trabalho. A página faz o mesmo: o texto rola à esquerda e a
janela real do app fica parada no canto direito (sticky), trocando de tela conforme a seção
(`data-passo` / `data-vista`, trocada por IntersectionObserver em `site.js`). No celular não há palco:
cada seção traz a própria imagem. Momento de movimento único: a janela "chega" ao canto ao abrir a página.

## Cor
- Papel `#E6EAF0` (fundo), papel claro `#F4F6F9`, papel escuro `#D3D9E4` (degraus de tom, sem linhas)
- Tinta `#111B3A` (texto, faixas escuras, plano Pro), tinta suave `#3B4666`
- Laranja `#E8964A`: o mesmo do app. Só na ação principal, no selo "Recomendado" e em detalhes do app (marca, pontos do ritmo, marcadores das listas dos documentos)

## Tipo
Fonte do sistema (`ui-sans-serif`/SF/Segoe/Roboto), sem arquivo externo. Título 800, tracking -0.03 a
-0.045em, entrelinha 0.95 a 1.02, no máximo 2 linhas. Texto 18px, entrelinha 1.55. Escala: h1 (3 a 5,75rem),
h2 (2 a 3,1rem), texto.

## Forma
Cantos de 14px em botões, campos, teclas e cartões; 20px nos planos. Botões chapados, uma cor.
Sombra só na janela do app (flutua). Sem degradê, sem vidro, sem fios finos.

## Imagens
Prints reais da janela do app, convertidos para webp (800x1280, com transparência) em `img/`:
chat-explicar (25), corrigir (31, com a linha "Voz: voz de teste" apagada), conversa (22),
revisao (34), pronuncia (37), bolinha (42). Os prints têm a janela translúcida, por isso mostram o fundo da página.

## Decisões e descartes
- Ação principal: "Baixar grátis para Mac" (releases/latest), com "Windows e Linux em breve" ao lado, discreto. Sem formulário de e-mail, sem "beta" e sem "lista de espera" (rodada 2).
- Planos: três cartões, Grátis / Pro / Fluente. O Pro fica no meio, em tinta, mais alto (margem negativa) e com o selo laranja "Recomendado"; Grátis e Fluente em papel claro. Não se assina pelo site: os botões de Pro e Fluente levam ao download ("Baixar para assinar o Pro") com a dica "Assine pelo app, em Preferências". O Grátis diz "10 pedidos ao tutor por dia"; os limites dos planos pagos ficam como "uso justo" e os números exatos só aparecem no app (são provisórios).
- Nome "Fluente" é provisório: comentário no topo de `index.html` diz onde trocar.
- `site.js` só troca a imagem da janela; não há mais lógica de formulário.
- Sem nomes de tecnologia e sem concorrentes na página de divulgação. Exceção: `privacidade.html` nomeia Stripe, Anthropic, Supabase e Vercel, porque a LGPD pede dizer com quem os dados são divididos.
- "Primeira vez no Mac" (`#primeira-vez`, fundo papel escuro, passos numerados em círculos de tinta): o app do Mac não tem assinatura da Apple, então o texto ensina o "Abrir Mesmo Assim" (macOS 15 ou mais novo; botão direito > Abrir no 14 ou mais antigo) e avisa que a atualização no Mac é manual, pelo botão Baixar do aviso do app. Linkada do herói e do FAQ. Quando o Mac for assinado, apagar a seção, o link do herói e os trechos de atualização manual (index, termos).
- Termos e privacidade (`termos.html`, `privacidade.html`): mesma pele, coluna de 46rem, resumo em caixa clara, índice de atalhos, rodapé com os dois links em todas as páginas. As lacunas (nome e documento do responsável, e-mail de contato) saem como `<mark class="todo">[TODO: ...]</mark>`, em laranja forte, para ninguém publicar sem ver. Não inventar dados: preencher com os reais.
- Descartado: fileira de três vantagens com ícone, depoimentos e números de vaidade (não existem ainda).
- Prints com área de trabalho ou barra de menus (01, 02, 06 a 11) ficaram de fora por poderem ter dado pessoal.
