import type { LimiteAtingido } from '../../shared/conta';
import { TEXTO_STRIPE_FALHOU, textoDoLimiteDeDia, textoDoLimiteDeMes } from '../../shared/conta-textos';
import { api } from '../comum/api';
import { h } from '../comum/dom';
import { icone } from '../comum/icones';
import { medidorDePedidos, medidorDoMes } from '../comum/medidor';
import { navegacao } from './navegacao';

let contador = 0;

/** Botão "Gerenciar assinatura": abre o portal da Stripe; mostra o anel enquanto espera e avisa se falhar. */
function botaoGerenciar(): { botao: HTMLButtonElement; falha: HTMLElement } {
  const botao = h('button', { class: 'btn primario', type: 'button' }, 'Gerenciar assinatura');
  const falha = h('p', { class: 'cmsg falha', role: 'alert', hidden: true });
  botao.addEventListener('click', () => {
    if (botao.disabled) return;
    botao.disabled = true;
    botao.setAttribute('aria-busy', 'true');
    botao.replaceChildren(h('span', { class: 'anel' }), 'Abrindo a Stripe…');
    falha.hidden = true;
    void api.conta
      .gerenciar()
      .catch(() => ({ ok: false as const }))
      .then((r) => {
        botao.disabled = false;
        botao.removeAttribute('aria-busy');
        botao.replaceChildren('Gerenciar assinatura');
        if (!r.ok) {
          falha.replaceChildren(icone('alerta'), TEXTO_STRIPE_FALHOU);
          falha.hidden = false;
        }
      });
  });
  return { botao, falha };
}

/** Cartão que aparece no lugar da resposta do tutor quando o limite acabou. */
export function cartaoDeLimite(limite: LimiteAtingido): HTMLElement {
  const id = `limite-t-${++contador}`;
  if (limite.tipo === 'dia') {
    const t = textoDoLimiteDeDia(limite.uso);
    const total = limite.uso.limiteDia ?? limite.uso.hoje;
    const assinar = h('button', { class: 'btn primario', type: 'button' }, 'Assinar');
    assinar.addEventListener('click', () => navegacao.abrirPlanos(assinar));
    return h(
      'section',
      { class: 'cartao-limite', role: 'alert', 'aria-labelledby': id },
      h('h3', { id }, t.titulo),
      medidorDePedidos({ usados: total, limite: total, periodo: 'hoje', rotulo: 'Pedidos usados hoje' }),
      h('p', null, t.texto),
      h('div', { class: 'acoes' }, assinar),
    );
  }
  const t = textoDoLimiteDeMes(limite.plano, limite.uso);
  const total = limite.uso.limiteMes ?? limite.uso.mes;
  const extra = t.temGerenciar ? botaoGerenciar() : null;
  return h(
    'section',
    { class: 'cartao-limite', role: 'alert', 'aria-labelledby': id },
    h('h3', { id }, t.titulo),
    medidorDoMes({ usados: total, limite: total, periodo: 'neste mês', rotulo: 'Pedidos usados neste mês' }),
    h('p', null, t.texto),
    extra ? h('div', { class: 'acoes' }, extra.botao) : null,
    extra ? extra.falha : null,
  );
}
