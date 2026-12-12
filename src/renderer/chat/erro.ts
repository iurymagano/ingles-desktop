import { erroPedePreferencias } from '../../shared/rotulos';
import type { ErroTutor } from '../../shared/tipos';
import { api } from '../comum/api';
import { h } from '../comum/dom';
import { icone } from '../comum/icones';
import { cartaoDeLimite } from './cartao-limite';
import { navegacao } from './navegacao';

/**
 * Erro amigável do tutor. Limite estourado vira o cartão de limite; "precisa entrar" leva ao painel Entrar;
 * os demais trazem "Abrir Preferências" e/ou "Tentar de novo" conforme o caso.
 */
export function blocoErro(e: ErroTutor, aoTentarDeNovo: () => void): HTMLElement {
  if (e.codigo === 'limite-atingido' && e.limite) return cartaoDeLimite(e.limite);
  const acoes: HTMLElement[] = [];
  if (e.codigo === 'precisa-entrar') {
    acoes.push(h('button', { class: 'btn primario', type: 'button', onclick: () => navegacao.entrar() }, 'Entrar'));
  } else if (erroPedePreferencias(e.codigo)) {
    acoes.push(h('button', { class: 'btn', type: 'button', onclick: () => void api.estado.abrirPreferencias() }, 'Abrir Preferências'));
  }
  if (e.tentarDeNovo) {
    acoes.push(h('button', { class: 'btn primario', type: 'button', onclick: aoTentarDeNovo }, 'Tentar de novo'));
  }
  return h(
    'div',
    { class: 'erro', role: 'alert' },
    h('div', { class: 'erro-t' }, icone('alerta'), h('span', null, e.mensagem)),
    acoes.length > 0 ? h('div', { class: 'erro-acoes' }, ...acoes) : null,
  );
}

export const ERRO_DESCONHECIDO: ErroTutor = { codigo: 'desconhecido', mensagem: 'Algo deu errado. Tente de novo.', tentarDeNovo: true };

/** Os três pontinhos de "pensando". */
export function pensando(rotulo: string): HTMLElement {
  return h(
    'div',
    { class: 'pensando', role: 'status', 'aria-label': rotulo },
    h('span', { class: 'ponto' }),
    h('span', { class: 'ponto' }),
    h('span', { class: 'ponto' }),
    h('span', { class: 'so-leitor' }, rotulo),
  );
}
