import './controles.css';
import './controle-repetir.css';
import { PAUSA_LOOP_MS, type PassoLoop, REPETICOES_OPCOES, REPETICOES_PADRAO, agendaDoLoop, executarLoop } from '../../shared/loop';
import { player } from './audio';
import { avisar } from './aviso';
import { h } from './dom';
import { icone } from './icones';

/**
 * Onde a faixa do loop aparece: a linha do item que contém o botão (exemplo, trecho, frase do chat, fala do
 * parceiro, frase de "Mais natural" e de "Ajuda", botões da revisão). Todas são linhas que quebram (`.live`), e a
 * faixa ocupa uma linha só dela, abaixo do conteúdo, sem apertar o texto. Um lugar novo com repetir entra aqui.
 */
const ANFITRIAO = '.ex, .part, .phrase, .bolha-parceiro, .cartao-frase, .rev-audio';
const TEMPO_SEGURAR_MS = 450;

/** Quantas vezes repetir; a escolha feita segurando o botão vale até fechar o app. */
let repeticoes: number = REPETICOES_PADRAO;
let loopAtual: { parar(silencioso?: boolean): void } | null = null;

/** Para o loop em andamento (e o som dele). O microfone usa isto antes de gravar. */
export function pararLoopAtual(): void {
  loopAtual?.parar();
}

function rotuloBotao(): string {
  return `Repetir ${repeticoes} vezes (segure para escolher 3, 5 ou 10)`;
}

interface Faixa {
  el: HTMLElement;
  aoPasso(p: PassoLoop): void;
}

function criarFaixa(vezes: number, aoParar: () => void): Faixa {
  const tracos = Array.from({ length: vezes }, () => h('span', { class: 'traco' }));
  const contador = h('span', { class: 'cnt' }, `1/${vezes}`);
  const estado = h('span', { class: 'st' }, 'ouvindo');
  const parar = h('button', { class: 'pare', type: 'button', onclick: aoParar }, h('span', { class: 'quad' }), 'Parar');
  const el = h(
    'div',
    { class: 'loop', role: 'group', 'aria-label': `Repetindo ${vezes} vezes` },
    h('div', { class: 'dots', 'aria-hidden': 'true' }, ...tracos),
    contador,
    estado,
    parar,
  );
  // Muitos traços ficam mais finos para caber na linha.
  if (vezes > 5) el.classList.add('muitos');
  return {
    el,
    aoPasso: (p) => {
      tracos.forEach((t, i) => {
        t.classList.toggle('feito', i < p.vez - 1);
        t.classList.toggle('atual', i === p.vez - 1);
      });
      contador.textContent = `${p.vez}/${p.de}`;
      estado.textContent = p.tipo === 'tocar' ? 'ouvindo' : 'pausa: repita em voz alta';
    },
  };
}

function iniciar(botao: HTMLButtonElement, idAudio: string, texto: string, vezes: number): void {
  loopAtual?.parar();
  const anfitriao = botao.closest<HTMLElement>(ANFITRIAO) ?? botao.parentElement ?? botao;
  let parado = false;
  let acordar: (() => void) | null = null;
  let tocandoPeloLoop = false;

  const ctrl = {
    parar(silencioso = false): void {
      if (parado) return;
      parado = true;
      acordar?.();
      // Quando outro áudio assumiu, não se interrompe o som dele.
      if (!silencioso) player.parar();
    },
  };
  loopAtual = ctrl;

  const faixa = criarFaixa(vezes, () => ctrl.parar());
  anfitriao.append(faixa.el);
  anfitriao.classList.add('live');
  // Item no fim da lista: a faixa com o contador e o "Parar" nasce abaixo da área rolável; traz para a vista.
  faixa.el.scrollIntoView({ block: 'nearest' });
  botao.classList.add('on');
  botao.setAttribute('aria-pressed', 'true');

  // Qualquer áudio que comece fora do loop (outro botão, microfone) encerra o loop.
  const desassinar = player.aoMudar((id) => {
    if (id !== null && !tocandoPeloLoop) ctrl.parar(true);
  });

  void executarLoop(agendaDoLoop(vezes, PAUSA_LOOP_MS), {
    tocar: async () => {
      tocandoPeloLoop = true;
      try {
        const r = await player.tocar(idAudio, texto);
        if (r.resultado === 'erro') avisar(r.mensagem ?? 'Não consegui tocar o áudio.');
        return r.resultado;
      } finally {
        tocandoPeloLoop = false;
      }
    },
    esperar: (ms) =>
      new Promise<void>((ok) => {
        const fim = () => {
          clearTimeout(t);
          acordar = null;
          ok();
        };
        const t = setTimeout(fim, ms);
        acordar = fim;
      }),
    aoPasso: faixa.aoPasso,
    // Se a tela foi redesenhada e o botão saiu da página, o loop não tem mais onde aparecer.
    parado: () => parado || !botao.isConnected,
  }).then(() => {
    parado = true;
    desassinar();
    faixa.el.remove();
    anfitriao.classList.remove('live');
    botao.classList.remove('on');
    botao.setAttribute('aria-pressed', 'false');
    if (loopAtual === ctrl) loopAtual = null;
  });
}

function abrirMenu(botao: HTMLButtonElement, aoEscolher: (n: number) => void): void {
  const itens = REPETICOES_OPCOES.map((n) =>
    h(
      'button',
      {
        class: n === repeticoes ? 'rep-item on' : 'rep-item',
        type: 'button',
        role: 'menuitemradio',
        'aria-checked': String(n === repeticoes),
        onclick: () => {
          fechar();
          aoEscolher(n);
        },
      },
      `${n} vezes`,
    ),
  );
  const menu = h('div', { class: 'rep-menu', role: 'menu', 'aria-label': 'Quantas vezes repetir' }, ...itens);
  (document.querySelector('.janela') ?? document.body).append(menu);
  const r = botao.getBoundingClientRect();
  const altura = menu.offsetHeight;
  const largura = menu.offsetWidth;
  const top = r.top - altura - 6 >= 8 ? r.top - altura - 6 : r.bottom + 6;
  menu.style.top = `${top}px`;
  menu.style.left = `${Math.max(8, Math.min(r.right - largura, window.innerWidth - largura - 8))}px`;
  itens.find((i) => i.classList.contains('on'))?.focus();

  function fechar(): void {
    menu.remove();
    document.removeEventListener('pointerdown', fora, true);
    window.removeEventListener('keydown', teclado, true);
  }
  function fora(e: Event): void {
    if (!menu.contains(e.target as Node)) fechar();
  }
  function teclado(e: KeyboardEvent): void {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    e.preventDefault();
    fechar();
    botao.focus();
  }
  document.addEventListener('pointerdown', fora, true);
  window.addEventListener('keydown', teclado, true);
}

/**
 * Botão de repetir ao lado do áudio: toca o mesmo texto 3 vezes (ou 5 ou 10, segurando o botão),
 * com uma pausa depois de cada uma para falar junto. Clicar de novo, ou em "Parar", encerra.
 * `idAudio` é o mesmo do `botaoAudio` do item, para o botão de som acender durante o loop.
 */
export function botaoRepetir(idAudio: string, texto: string): HTMLButtonElement {
  const botao = h(
    'button',
    { class: 'rp', type: 'button', 'aria-pressed': 'false', 'aria-label': rotuloBotao(), title: rotuloBotao(), 'data-controle': 'repetir' },
    icone('rep'),
  );
  const atualizarRotulo = () => {
    botao.setAttribute('aria-label', rotuloBotao());
    botao.title = rotuloBotao();
  };

  let segurou = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cancelarTimer = () => clearTimeout(timer);
  const escolher = () =>
    abrirMenu(botao, (n) => {
      repeticoes = n;
      atualizarRotulo();
      iniciar(botao, idAudio, texto, n);
    });

  botao.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    segurou = false;
    cancelarTimer();
    timer = setTimeout(() => {
      segurou = true;
      escolher();
    }, TEMPO_SEGURAR_MS);
  });
  for (const ev of ['pointerup', 'pointerleave', 'pointercancel'] as const) botao.addEventListener(ev, cancelarTimer);
  // Botão direito (ou a tecla de menu) também abre a escolha: dá o mesmo caminho a quem usa teclado.
  botao.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    cancelarTimer();
    escolher();
  });
  botao.addEventListener('click', () => {
    if (segurou) {
      segurou = false;
      return;
    }
    if (botao.classList.contains('on')) pararLoopAtual();
    else iniciar(botao, idAudio, texto, repeticoes);
  });
  return botao;
}
