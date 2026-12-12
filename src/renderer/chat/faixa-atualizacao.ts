import { textoDaFaixa } from '../../shared/atualizacao';
import type { EstadoAtualizacao } from '../../shared/atualizacao';
import { api } from '../comum/api';
import { h } from '../comum/dom';
import { icone } from '../comum/icones';

/** Versões que a pessoa dispensou: o aviso só volta quando sai uma versão mais nova (ou ao abrir o app de novo). */
const dispensadas = new Set<string>();

export interface FaixaAtualizacao {
  el: HTMLElement;
}

/**
 * Faixa entre o cabeçalho e a aba: "Versão 1.4.0 disponível." com Baixar (Mac) ou
 * "Versão 1.4.0 pronta para instalar." com Reiniciar para atualizar (Windows e Linux).
 */
export function criarFaixaAtualizacao(): FaixaAtualizacao {
  const texto = h('span');
  const botao = h('button', { class: 'btn primario', type: 'button' });
  const dispensar = h('button', { class: 'x', type: 'button', 'aria-label': 'Dispensar aviso de atualização', title: 'Dispensar' }, icone('x'));
  const el = h('div', { class: 'aviso-versao', role: 'status', hidden: true }, texto, botao, dispensar);
  let versao: string | null = null;

  botao.addEventListener('click', () => {
    if (botao.disabled) return;
    botao.disabled = true;
    // No Mac abre a página no navegador (a faixa fica); no Windows e no Linux o app fecha para instalar.
    void api.atualizacao.executar().finally(() => {
      botao.disabled = false;
    });
  });
  dispensar.addEventListener('click', () => {
    if (versao) dispensadas.add(versao);
    el.hidden = true;
  });

  function desenhar(e: EstadoAtualizacao): void {
    const t = textoDaFaixa(e);
    versao = e.versao;
    if (!t || (e.versao && dispensadas.has(e.versao))) {
      el.hidden = true;
      return;
    }
    texto.textContent = t.texto;
    botao.textContent = t.botao;
    el.hidden = false;
  }

  api.atualizacao.aoMudar(desenhar);
  void api.atualizacao.obter().then(desenhar);
  return { el };
}
