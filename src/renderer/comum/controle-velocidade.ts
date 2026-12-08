import './controles.css';
import {
  PAUSA_TODAS_MAX,
  PAUSA_TODAS_MIN,
  PRESETS_VELOCIDADE,
  VELOCIDADE_MAX,
  VELOCIDADE_MIN,
  VELOCIDADE_PADRAO,
  textoPausa,
  textoVelocidade,
} from '../../shared/vozes';
import { avisar } from './aviso';
import { configStore } from './config-store';
import { h } from './dom';
import { icone } from './icones';

const LARGURA_POPOVER = 250;
const FOLGA = 8;

export interface OpcoesVelocidade {
  /** Mostra também a pausa entre os itens do "Ouvir todas" (só faz sentido na aba Palavras). */
  comPausa?: boolean;
}

function faixa(id: string, min: number, max: number, passo: number, rotulo: string): HTMLInputElement {
  return h('input', { id, class: 'vel-faixa', type: 'range', min, max, step: passo, 'aria-label': rotulo });
}

function pintarFaixa(el: HTMLInputElement): void {
  const min = Number(el.min);
  const max = Number(el.max);
  el.style.setProperty('--pct', `${((Number(el.value) - min) / (max - min)) * 100}%`);
}

/**
 * Botão "0,85x" que abre o popover da velocidade da fala. A escolha vale para todo o app (é a
 * mesma das Preferências): o Kokoro já gera o áudio nessa velocidade.
 */
export function botaoVelocidade(opcoes: OpcoesVelocidade = {}): HTMLElement {
  const texto = h('span', { class: 'vel-valor' }, textoVelocidade(VELOCIDADE_PADRAO));
  const botao = h(
    'button',
    {
      class: 'vel-btn',
      type: 'button',
      'aria-haspopup': 'dialog',
      'aria-expanded': 'false',
      'aria-label': 'Velocidade da fala',
      title: 'Velocidade da fala',
      'data-controle': 'velocidade',
    },
    icone('spd'),
    texto,
  );
  const raiz = h('span', { class: 'vel' }, botao);

  let velocidade = VELOCIDADE_PADRAO;
  let pausa = 0;
  let popover: HTMLElement | null = null;
  let refresco: (() => void) | null = null;

  const salvar = async (parcial: { velocidade?: number; pausaTodas?: number }) => {
    try {
      await configStore.salvar(parcial);
    } catch {
      avisar('Não consegui guardar a velocidade agora.');
    }
  };

  configStore.aoMudar((c) => {
    velocidade = c.velocidade;
    pausa = c.pausaTodas;
    texto.textContent = textoVelocidade(velocidade);
    refresco?.();
  });

  function montarPopover(): HTMLElement {
    const presets = PRESETS_VELOCIDADE.map((p) =>
      h(
        'button',
        { class: 'vel-preset', type: 'button', role: 'menuitemradio', 'data-valor': p.valor, onclick: () => void aplicar(p.valor) },
        h('span', null, p.rotulo),
        h('b', null, textoVelocidade(p.valor)),
      ),
    );
    const slider = faixa('vel-faixa', VELOCIDADE_MIN, VELOCIDADE_MAX, 0.05, 'Velocidade da fala, ajuste fino');
    const atual = h('b', { class: 'vel-atual' });
    const escala = h('div', { class: 'vel-escala' }, h('span', null, textoVelocidade(VELOCIDADE_MIN)), atual, h('span', null, textoVelocidade(VELOCIDADE_MAX)));
    slider.addEventListener('input', () => {
      atual.textContent = textoVelocidade(Number(slider.value));
      pintarFaixa(slider);
    });
    slider.addEventListener('change', () => void aplicar(Number(slider.value)));

    const filhos: Node[] = [h('h3', { class: 'vel-tit' }, 'Velocidade da fala'), h('div', { class: 'vel-presets', role: 'menu' }, ...presets), slider, escala];

    let sliderPausa: HTMLInputElement | null = null;
    let valorPausa: HTMLElement | null = null;
    if (opcoes.comPausa) {
      sliderPausa = faixa('vel-pausa', PAUSA_TODAS_MIN, PAUSA_TODAS_MAX, 0.25, 'Pausa entre as palavras do Ouvir todas');
      valorPausa = h('b', { class: 'vel-atual' });
      const sp = sliderPausa;
      const vp = valorPausa;
      sp.addEventListener('input', () => {
        vp.textContent = textoPausa(Number(sp.value));
        pintarFaixa(sp);
      });
      sp.addEventListener('change', () => void salvar({ pausaTodas: Number(sp.value) }));
      filhos.push(
        h('div', { class: 'vel-sep' }),
        h('div', { class: 'vel-linha-pausa' }, h('span', null, 'Pausa entre as palavras'), valorPausa),
        sp,
      );
    }

    refresco = () => {
      for (const p of presets) {
        const ativo = Math.abs(Number(p.dataset.valor) - velocidade) < 0.001;
        p.classList.toggle('on', ativo);
        p.setAttribute('aria-checked', String(ativo));
      }
      if (document.activeElement !== slider) slider.value = String(velocidade);
      atual.textContent = textoVelocidade(Number(slider.value));
      pintarFaixa(slider);
      if (sliderPausa && valorPausa && document.activeElement !== sliderPausa) {
        sliderPausa.value = String(pausa);
        valorPausa.textContent = textoPausa(pausa);
        pintarFaixa(sliderPausa);
      }
    };

    const pop = h('div', { class: 'vel-pop', role: 'dialog', 'aria-label': 'Velocidade da fala' }, ...filhos);
    return pop;
  }

  async function aplicar(valor: number): Promise<void> {
    velocidade = valor;
    refresco?.();
    await salvar({ velocidade: valor });
  }

  function posicionar(pop: HTMLElement): void {
    const r = botao.getBoundingClientRect();
    const altura = pop.offsetHeight;
    // Em cima do botão quando cabe (o do chat fica embaixo); senão, embaixo (o de Palavras fica no alto).
    const top = r.top - altura - FOLGA >= FOLGA ? r.top - altura - FOLGA : Math.min(r.bottom + FOLGA, window.innerHeight - altura - FOLGA);
    const left = Math.max(FOLGA, Math.min(r.right - LARGURA_POPOVER, window.innerWidth - LARGURA_POPOVER - FOLGA));
    pop.style.top = `${Math.max(FOLGA, top)}px`;
    pop.style.left = `${left}px`;
  }

  function fechar(devolverFoco = false): void {
    if (!popover) return;
    popover.remove();
    popover = null;
    refresco = null;
    botao.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', foraDoPopover, true);
    window.removeEventListener('keydown', teclado, true);
    window.removeEventListener('resize', aoRedimensionar);
    if (devolverFoco) botao.focus();
  }

  const foraDoPopover = (e: Event) => {
    const alvo = e.target as Node | null;
    if (alvo && (popover?.contains(alvo) || botao.contains(alvo))) return;
    fechar();
  };
  const teclado = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    // Esc fecha só o popover (o Esc do chat fecharia a janela inteira).
    e.stopPropagation();
    e.preventDefault();
    fechar(true);
  };
  const aoRedimensionar = () => fechar();

  function abrir(): void {
    popover = montarPopover();
    (document.querySelector('.janela') ?? document.body).append(popover);
    refresco?.();
    posicionar(popover);
    botao.setAttribute('aria-expanded', 'true');
    document.addEventListener('pointerdown', foraDoPopover, true);
    window.addEventListener('keydown', teclado, true);
    window.addEventListener('resize', aoRedimensionar);
    popover.querySelector<HTMLElement>('.vel-preset.on, .vel-preset')?.focus();
  }

  botao.addEventListener('click', () => (popover ? fechar() : abrir()));
  return raiz;
}

/** Linha pequena, alinhada à direita, para pôr o botão de velocidade logo acima da caixa de texto. */
export function linhaVelocidade(): HTMLElement {
  return h('div', { class: 'vel-linha' }, botaoVelocidade());
}
