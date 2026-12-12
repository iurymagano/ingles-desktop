import type { Ciclo, PlanoPago } from '../../shared/conta';
import {
  TEXTO_STRIPE_ABRIU,
  TEXTO_STRIPE_FALHOU,
  descricaoDoPlano,
  linhaDoAnual,
  notaDeAssinatura,
  precoPorCiclo,
  rotuloAssinar,
} from '../../shared/conta-textos';
import { ORDEM_PLANOS, nomeDoPlano, precoDoPlano } from '../../shared/planos';
import { api } from './api';
import { h } from './dom';
import { icone } from './icones';

export interface OpcoesEscolhaPlano {
  /** Depois que a Stripe abriu no navegador (o chat segue para "Confirmando pagamento"). */
  aoAbrirStripe?: (plano: PlanoPago, ciclo: Ciclo) => void;
}

export interface EscolhaPlano {
  el: HTMLElement;
  /** Foco no plano marcado (ao abrir a folha ou o bloco). */
  focar(): void;
  planoMarcado(): PlanoPago;
  cicloMarcado(): Ciclo;
}

let contador = 0;

/**
 * Escolha de plano: Mensal | Anual, Pro e Fluente, botão "Assinar o ..." e a nota de cobrança.
 * A mesma peça vale na folha do chat e dentro das Preferências.
 */
export function criarEscolhaPlano(opcoes: OpcoesEscolhaPlano = {}): EscolhaPlano {
  const n = ++contador;
  let ciclo: Ciclo = 'mensal';
  let plano: PlanoPago = 'pro';
  let abrindo = false;
  let abriu = false;

  // ---- Mensal | Anual ----
  const botoesCiclo = {
    mensal: h('button', { type: 'button', role: 'radio', 'data-ciclo': 'mensal' }, 'Mensal'),
    anual: h('button', { type: 'button', role: 'radio', 'data-ciclo': 'anual' }, 'Anual'),
  };
  const grupoCiclo = h('div', { class: 'ciclo', role: 'radiogroup', 'aria-label': 'Cobrança' }, botoesCiclo.mensal, botoesCiclo.anual);

  // ---- um cartão por plano ----
  const linhas = new Map<PlanoPago, { radio: HTMLInputElement; preco: HTMLElement; anual: HTMLElement }>();
  const cartoes = ORDEM_PLANOS.map((p) => {
    const radio = h('input', { type: 'radio', name: `plano-${n}`, value: p, id: `plano-${n}-${p}` });
    const preco = h('span', { class: 'preco' });
    const anual = h('span', { class: 'anual' });
    linhas.set(p, { radio, preco, anual });
    const desc = h(
      'span',
      { class: 'desc' },
      ...descricaoDoPlano(p).map((parte) => (parte.forte ? h('b', null, parte.texto) : parte.texto)),
      anual,
    );
    return h(
      'label',
      { class: 'opcao', for: radio.id },
      radio,
      h('span', { class: 'bolinha', 'aria-hidden': 'true' }),
      h('span', { class: 'nome' }, nomeDoPlano(p), p === 'pro' ? h('span', { class: 'selo ligado' }, 'Mais escolhido') : null),
      preco,
      desc,
    );
  });
  const opcoesEl = h('fieldset', { class: 'opcoes' }, h('legend', { class: 'so-leitor' }, 'Plano'), ...cartoes);

  // ---- botão e nota ----
  const botao = h('button', { class: 'btn primario g', type: 'button' });
  const nota = h('p', { class: 'dica', id: `plano-${n}-nota` });
  const falha = h('p', { class: 'cmsg falha', role: 'alert', hidden: true });
  const rodapeBotao = h('div', { class: 'campo', style: 'gap:10px' }, botao, falha, nota);
  const el = h('div', { class: 'escolha' }, grupoCiclo, opcoesEl, rodapeBotao);

  function desenharCiclo(): void {
    for (const c of ['mensal', 'anual'] as const) {
      const ativo = c === ciclo;
      botoesCiclo[c].classList.toggle('on', ativo);
      botoesCiclo[c].setAttribute('aria-checked', String(ativo));
      botoesCiclo[c].tabIndex = ativo ? 0 : -1;
    }
  }

  function desenhar(): void {
    desenharCiclo();
    for (const p of ORDEM_PLANOS) {
      const l = linhas.get(p);
      if (!l) continue;
      l.radio.checked = p === plano;
      const { valor, unidade } = precoPorCiclo(precoDoPlano(p, ciclo), ciclo);
      l.preco.replaceChildren(valor, h('small', null, unidade));
      l.anual.replaceChildren(...(ciclo === 'anual' ? [h('br'), linhaDoAnual(p)] : []));
    }
    if (abrindo) {
      botao.replaceChildren(h('span', { class: 'anel' }), 'Abrindo a Stripe…');
    } else {
      botao.replaceChildren(rotuloAssinar(plano));
    }
    botao.disabled = abrindo;
    if (abrindo) botao.setAttribute('aria-busy', 'true');
    else botao.removeAttribute('aria-busy');
    nota.textContent = abriu && !abrindo ? TEXTO_STRIPE_ABRIU : notaDeAssinatura(plano, ciclo);
    for (const b of Object.values(botoesCiclo)) b.disabled = abrindo;
    for (const l of linhas.values()) l.radio.disabled = abrindo;
  }

  function mudarCiclo(novo: Ciclo): void {
    if (abrindo || novo === ciclo) return;
    ciclo = novo;
    abriu = false;
    desenhar();
  }
  for (const c of ['mensal', 'anual'] as const) botoesCiclo[c].addEventListener('click', () => mudarCiclo(c));
  grupoCiclo.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    const novo: Ciclo = ciclo === 'mensal' ? 'anual' : 'mensal';
    mudarCiclo(novo);
    botoesCiclo[novo].focus();
  });
  for (const p of ORDEM_PLANOS) {
    linhas.get(p)?.radio.addEventListener('change', () => {
      plano = p;
      abriu = false;
      desenhar();
    });
  }

  botao.addEventListener('click', () => {
    if (abrindo) return;
    abrindo = true;
    falha.hidden = true;
    desenhar();
    const escolhido = plano;
    const cobranca = ciclo;
    void api.conta
      .assinar(escolhido, cobranca)
      .catch(() => ({ ok: false as const }))
      .then((r) => {
        abrindo = false;
        if (r.ok) {
          abriu = true;
          desenhar();
          opcoes.aoAbrirStripe?.(escolhido, cobranca);
        } else {
          falha.replaceChildren(icone('alerta'), TEXTO_STRIPE_FALHOU);
          falha.hidden = false;
          desenhar();
          botao.focus();
        }
      });
  });

  desenhar();
  return {
    el,
    focar: () => linhas.get(plano)?.radio.focus({ preventScroll: true }),
    planoMarcado: () => plano,
    cicloMarcado: () => ciclo,
  };
}
