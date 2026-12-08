import { aplicarResposta, dataLocal, diasEntre, proximaRevisao, textoProximaRevisao } from '../../shared/revisao';
import type { ItemPalavra, RespostaRevisao } from '../../shared/tipos';
import { api } from '../comum/api';
import { avisar } from '../comum/aviso';
import { botaoAudio } from '../comum/botao-audio';
import { botaoMicrofone } from '../comum/controle-microfone';
import { botaoRepetir } from '../comum/controle-repetir';
import { h } from '../comum/dom';
import { icone } from '../comum/icones';
import { palavras } from './palavras-store';

export interface Revisao {
  el: HTMLElement;
  /** Começa uma sessão com estas palavras (nesta ordem). */
  iniciar(ids: readonly string[]): void;
}

type Contagem = Record<RespostaRevisao, number>;

const hoje = (): string => dataLocal(new Date());

/** "amanhã, 8 de dez." / "em 3 dias, 10 de dez." / "hoje". */
function quando(data: string, dias: number): string {
  if (dias <= 0) return 'hoje';
  const [a, m, d] = data.split('-').map(Number) as [number, number, number];
  const curta = new Date(a, m - 1, d).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' });
  return `${textoProximaRevisao(dias)}, ${curta}`;
}

function minutos(ms: number): string {
  const m = Math.round(ms / 60_000);
  return m < 1 ? 'menos de 1 min' : `${m} min`;
}

export function criarRevisao(aoSair: () => void): Revisao {
  let fila: string[] = [];
  let pos = 0;
  let contagem: Contagem = { sabia: 0, dificil: 0, errei: 0 };
  let errados: string[] = [];
  let comeco = 0;
  let mostrouTraducao = false;
  let enviando = false;

  const el = h('section', { class: 'rev', 'aria-label': 'Revisão de palavras' });

  function iniciar(ids: readonly string[]): void {
    fila = ids.filter((id) => palavras.itens.some((p) => p.id === id));
    pos = 0;
    contagem = { sabia: 0, dificil: 0, errei: 0 };
    errados = [];
    comeco = Date.now();
    mostrouTraducao = false;
    enviando = false;
    desenhar();
  }

  /** A largura vai pelo CSSOM: o atributo style inline é barrado pela CSP da janela. */
  function barra(pct: number): HTMLElement {
    const preenchida = h('div', { class: 'rev-barra-i' });
    preenchida.style.width = `${pct}%`;
    return h('div', { class: 'rev-barra', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(pct) }, preenchida);
  }

  function topo(texto: string, pct: number): HTMLElement[] {
    return [
      h(
        'div',
        { class: 'rev-topo' },
        h('button', { class: 'voltar', type: 'button', onclick: aoSair }, icone('voltar'), h('span', null, 'Palavras')),
        h('b', { class: 'rev-prog', role: 'status' }, texto),
      ),
      barra(pct),
    ];
  }

  function desenhar(): void {
    const item = palavras.itens.find((p) => p.id === fila[pos]);
    if (pos >= fila.length) return void el.replaceChildren(...fim());
    if (!item) {
      // A palavra foi removida no meio da revisão: pula.
      fila.splice(pos, 1);
      return desenhar();
    }
    mostrouTraducao = false;
    el.replaceChildren(...cartao(item));
  }

  function cartao(item: ItemPalavra): HTMLElement[] {
    const total = fila.length;
    const termo = h('h2', { class: 'rev-termo', lang: 'en' }, item.termo);
    const dica = h('p', { class: 'rev-dica' }, 'Lembra o que significa?');
    const detalhe = h('div', { class: 'rev-detalhe', hidden: true }, h('p', { class: 'rev-trad' }, item.traducao), item.fraseOrigem ? h('p', { class: 'rev-fonte' }, `da conversa: ${item.fraseOrigem}`) : null);
    const acoes = h('div', { class: 'rev-acoes' });
    const mostrar = h('button', { class: 'rev-mostrar', type: 'button' }, 'Mostrar tradução');
    mostrar.addEventListener('click', () => {
      mostrouTraducao = true;
      dica.hidden = true;
      detalhe.hidden = false;
      acoes.replaceChildren(...botoesResposta(item));
      acoes.querySelector<HTMLElement>('button')?.focus();
    });
    acoes.append(mostrar);
    return [
      ...topo(`${pos + 1} de ${total}`, ((pos + 1) / total) * 100),
      h('div', { class: 'rev-cartao' }, termo, h(
        'div',
        { class: 'rev-audio' },
        botaoMicrofone(`rev:${item.id}`, item.termo),
        botaoAudio(`rev:${item.id}`, item.termo, `Ouvir: ${item.termo}`, true),
        botaoRepetir(`rev:${item.id}`, item.termo),
      ), dica, detalhe),
      acoes,
    ];
  }

  function botoesResposta(item: ItemPalavra): HTMLElement[] {
    const dia = hoje();
    const opcoes: ReadonlyArray<{ r: RespostaRevisao; nome: string; classe: string }> = [
      { r: 'errei', nome: 'Errei', classe: 'errei' },
      { r: 'dificil', nome: 'Difícil', classe: 'dificil' },
      { r: 'sabia', nome: 'Sabia', classe: 'sabia' },
    ];
    return opcoes.map(({ r, nome, classe }) => {
      const dias = diasEntre(dia, aplicarResposta(item.revisao, r, dia).proxima);
      const intervalo = r === 'errei' && dias <= 0 ? 'hoje de novo' : textoProximaRevisao(dias);
      return h(
        'button',
        { class: `rev-resp ${classe}`, type: 'button', 'data-resposta': r, onclick: () => void responder(item, r) },
        h('b', null, nome),
        h('small', null, intervalo),
      );
    });
  }

  async function responder(item: ItemPalavra, r: RespostaRevisao): Promise<void> {
    if (enviando || !mostrouTraducao) return;
    enviando = true;
    try {
      await api.palavras.revisar(item.id, r);
    } catch {
      enviando = false;
      avisar('Não consegui guardar sua resposta. Tente de novo.');
      return;
    }
    enviando = false;
    contagem[r]++;
    if (r === 'errei') errados.push(item.id);
    pos++;
    desenhar();
  }

  function fim(): HTMLElement[] {
    const total = fila.length;
    const acertos = contagem.sabia + contagem.dificil;
    const dia = hoje();
    const daSessao = fila.map((id) => palavras.itens.find((p) => p.id === id)).filter((p): p is ItemPalavra => p !== undefined);
    // Quantas voltam hoje, amanhã... (agrupadas pelo número de dias).
    const grupos = new Map<number, number>();
    for (const p of daSessao) {
      const d = Math.max(0, diasEntre(dia, p.revisao.proxima));
      grupos.set(d, (grupos.get(d) ?? 0) + 1);
    }
    const frases = [...grupos.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([d, n]) => `${n} ${n === 1 ? 'volta' : 'voltam'} ${d === 0 ? 'hoje' : d === 1 ? 'amanhã' : `em ${d} dias`}`);
    const prox = proximaRevisao(palavras.itens, dia);
    const aindaErradas = errados.filter((id) => palavras.itens.some((p) => p.id === id));
    const elogio =
      total === 0
        ? 'Nada para revisar agora.'
        : acertos === total
          ? 'Você acertou todas. Muito bem.'
          : acertos === 0
            ? 'Sem problema: elas voltam para você ainda hoje.'
            : `Você acertou ${acertos} ${acertos === 1 ? 'palavra' : 'palavras'}. Boa.`;
    const tile = (n: number, nome: string, classe: string) => h('div', { class: `rev-tile ${classe}` }, h('b', null, String(n)), h('span', null, nome));
    return [
      ...topo(`${total} de ${total}`, 100),
      h(
        'div',
        { class: 'rev-fim' },
        h('div', { class: 'rev-nota' }, h('b', null, String(acertos)), h('span', null, `de ${total}`)),
        h('h2', null, `Revisão concluída em ${minutos(Date.now() - comeco)}`),
        h('p', { class: 'rev-elogio' }, elogio),
        h('div', { class: 'rev-tiles' }, tile(contagem.sabia, 'Sabia', 'sabia'), tile(contagem.dificil, 'Difícil', 'dificil'), tile(contagem.errei, 'Errei', 'errei')),
        prox
          ? h(
              'div',
              { class: 'rev-prox' },
              h('b', null, `Próxima revisão: ${quando(prox.data, prox.dias)}`),
              frases.length > 0 ? h('p', null, `${frases.join(', ')}.`.replace(/^./, (c) => c.toUpperCase())) : null,
            )
          : null,
      ),
      h(
        'div',
        { class: 'rev-final' },
        h('button', { class: 'cta', type: 'button', onclick: aoSair }, 'Voltar às palavras'),
        aindaErradas.length > 0
          ? h('button', { class: 'rev-outro', type: 'button', onclick: () => iniciar(aindaErradas) }, aindaErradas.length === 1 ? 'Rever a que errei agora' : `Rever as ${aindaErradas.length} que errei agora`)
          : null,
      ),
    ];
  }

  return { el, iniciar };
}
