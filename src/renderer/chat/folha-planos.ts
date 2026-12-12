import { nomeDoPlano } from '../../shared/planos';
import type { Ciclo, Plano, PlanoPago } from '../../shared/conta';
import { criarEscolhaPlano } from '../comum/escolha-plano';
import { h } from '../comum/dom';
import { icone } from '../comum/icones';

export interface OpcoesFolhaPlanos {
  /** Elemento da janela onde a folha sobe (precisa ser `position: relative`). */
  raiz: HTMLElement;
  planoAtual: Plano;
  /** Botão que abriu a folha: o foco volta para ele ao fechar. */
  abridor: HTMLElement | null;
  /** A Stripe abriu no navegador. A folha já fechou (sem devolver o foco: a próxima tela cuida dele). */
  aoAbrirStripe: (plano: PlanoPago, ciclo: Ciclo) => void;
}

let aberta: { fechar(devolverFoco: boolean): void } | null = null;

const FOCAVEIS = 'button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])';

/** "Escolha seu plano": folha que sobe sobre o chat. Esc ou X fecham; o foco fica preso dentro dela. */
export function abrirFolhaDePlanos(o: OpcoesFolhaPlanos): void {
  aberta?.fechar(false);
  const escolha = criarEscolhaPlano({
    aoAbrirStripe: (plano, ciclo) => {
      fechar(false);
      o.aoAbrirStripe(plano, ciclo);
    },
  });
  const fecharX = h('button', { class: 'x', type: 'button', 'aria-label': 'Fechar', title: 'Fechar (Esc)', onclick: () => fechar(true) }, icone('x'));
  const folha = h(
    'div',
    { class: 'folha', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'folha-planos-t', tabindex: '-1' },
    h(
      'div',
      { class: 'folha-cab' },
      h('div', null, h('h2', { id: 'folha-planos-t' }, 'Escolha seu plano'), h('p', null, `Você está no plano ${nomeDoPlano(o.planoAtual)}.`)),
      fecharX,
    ),
    escolha.el,
    h('p', { class: 'folha-nota' }, 'Pedido é cada vez que você pede ao tutor para explicar, conversar ou corrigir.'),
  );
  const veu = h('div', { class: 'folha-veu' }, folha);
  veu.addEventListener('click', (e) => {
    if (e.target === veu) fechar(true);
  });

  function aoTeclar(e: KeyboardEvent): void {
    if (e.key === 'Escape') {
      // O Esc fecha só a folha, não a janela do chat.
      e.stopImmediatePropagation();
      e.preventDefault();
      fechar(true);
      return;
    }
    if (e.key !== 'Tab') return;
    const foco = [...folha.querySelectorAll<HTMLElement>(FOCAVEIS)].filter((x) => x.offsetParent !== null || x === document.activeElement);
    const primeiro = foco[0];
    const ultimo = foco[foco.length - 1];
    if (!primeiro || !ultimo) {
      e.preventDefault();
      return;
    }
    const ativo = document.activeElement;
    if (e.shiftKey && (ativo === primeiro || ativo === folha)) {
      e.preventDefault();
      ultimo.focus();
    } else if (!e.shiftKey && ativo === ultimo) {
      e.preventDefault();
      primeiro.focus();
    }
  }

  function fechar(devolverFoco: boolean): void {
    if (aberta?.fechar !== fechar) return;
    aberta = null;
    window.removeEventListener('keydown', aoTeclar, true);
    veu.remove();
    if (devolverFoco && o.abridor?.isConnected) o.abridor.focus({ preventScroll: true });
  }

  aberta = { fechar };
  window.addEventListener('keydown', aoTeclar, true);
  o.raiz.append(veu);
  escolha.focar();
}

/** Fecha a folha se estiver aberta (a sessão acabou, por exemplo). */
export function fecharFolhaDePlanos(): void {
  aberta?.fechar(false);
}
