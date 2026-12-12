import { dataCurta } from '../../shared/rotulos';
import { criadaHoje, dataLocal, proximaRevisao, textoProximaRevisao, vencidasHoje } from '../../shared/revisao';
import { filtrarPalavras } from '../../shared/texto';
import type { ItemPalavra } from '../../shared/tipos';
import { api } from '../comum/api';
import { player } from '../comum/audio';
import { avisar } from '../comum/aviso';
import { botaoAudio } from '../comum/botao-audio';
import { configStore } from '../comum/config-store';
import { botaoVelocidade } from '../comum/controle-velocidade';
import { h } from '../comum/dom';
import { icone, trocarIcone } from '../comum/icones';
import { palavras } from './palavras-store';
import { prefs } from './prefs-store';
import { criarRevisao } from './revisao-ui';

export interface AbaPalavras {
  el: HTMLElement;
  ativar(): void;
  desativar(): void;
}

export function criarAbaPalavras(): AbaPalavras {
  let consulta = '';
  /** Enquanto "Ouvir todas" roda, `true`; mudar para `false` interrompe a fila. */
  let lendoTodas = false;

  const busca = h('input', {
    class: 'busca-campo',
    type: 'search',
    placeholder: 'Buscar palavra ou expressão',
    'aria-label': 'Buscar nas palavras salvas',
    autocomplete: 'off',
    spellcheck: 'false',
  });
  const buscaBox = h('label', { class: 'search' }, icone('srch'), busca);
  const contador = h('b', { class: 'contador', role: 'status' });
  const iconeTodas = icone('play', 'cheio');
  const rotuloTodas = h('span', null, 'Ouvir todas');
  const todas = h('button', { class: 'all', type: 'button', onclick: () => void alternarTodas() }, iconeTodas, rotuloTodas);
  const barra = h('div', { class: 'bar' }, contador, h('div', { class: 'grp' }, botaoVelocidade({ comPausa: true }), todas));
  const lista = h('div', { class: 'list', role: 'list', 'aria-label': 'Palavras salvas' });
  const nada = h('div', { class: 'empty2', hidden: true });
  const notaAuto = h('p', { class: 'auto-nota' }, icone('okc'), h('span', null, 'Salva automaticamente cada trecho explicado'));
  const faixa = h('div', { class: 'rev-faixa', hidden: true });
  const conteudo = h('div', { class: 'pal-lista' }, notaAuto, faixa, buscaBox, barra, lista, nada);
  const revisao = criarRevisao(() => sairDaRevisao());
  revisao.el.hidden = true;
  const el = h('section', { class: 'aba', id: 'aba-palavras', role: 'tabpanel', 'aria-label': 'Palavras', hidden: true }, conteudo, revisao.el);

  function comecarRevisao(ids: readonly string[]): void {
    if (lendoTodas) void alternarTodas();
    conteudo.hidden = true;
    revisao.el.hidden = false;
    revisao.iniciar(ids);
    revisao.el.querySelector<HTMLElement>('button')?.focus();
  }
  function sairDaRevisao(): void {
    revisao.el.hidden = true;
    conteudo.hidden = false;
    desenhar();
  }

  busca.addEventListener('input', () => {
    consulta = busca.value;
    desenhar();
  });

  function visiveis(): ItemPalavra[] {
    return filtrarPalavras(palavras.itens, consulta);
  }

  function linha(item: ItemPalavra): HTMLElement {
    const data = dataCurta(item.criadoEm);
    const nova = criadaHoje(item.criadoEm, dataLocal(new Date()));
    return h(
      'div',
      { class: nova ? 'w nova' : 'w', role: 'listitem', 'data-id': item.id, title: data ? `Salva em ${data}` : null },
      nova ? h('span', { class: 'ponto-novo', role: 'img', 'aria-label': 'Nova de hoje' }) : null,
      h(
        'div',
        { class: 't' },
        h('b', { lang: 'en' }, item.termo),
        ' ',
        h('em', null, `= ${item.traducao}`),
        h(
          'div',
          { class: 'fonte' },
          h('span', { class: 'fonte-frase', lang: 'en' }, item.fraseOrigem),
          nova ? h('span', { class: 'fonte-data hoje' }, 'hoje') : data ? h('span', { class: 'fonte-data' }, data) : null,
        ),
      ),
      h(
        'button',
        {
          class: 'rm',
          type: 'button',
          'aria-label': `Remover: ${item.termo}`,
          title: 'Remover',
          onclick: () => void remover(item),
        },
        icone('x'),
      ),
      botaoAudio(`pal:${item.id}`, item.termo, `Ouvir: ${item.termo}`),
    );
  }

  async function remover(item: ItemPalavra): Promise<void> {
    try {
      await api.palavras.remover(item.id);
      await palavras.recarregar();
    } catch {
      avisar('Não consegui remover agora. Tente de novo.');
    }
  }

  function desenhar(): void {
    const todasAsPalavras = palavras.itens;
    const itens = visiveis();
    const vazio = todasAsPalavras.length === 0;
    const semResultado = !vazio && itens.length === 0;

    buscaBox.classList.toggle('off', vazio);
    busca.disabled = vazio;
    todas.disabled = itens.length === 0;
    todas.classList.toggle('off', itens.length === 0);

    const n = itens.length;
    const dia = dataLocal(new Date());
    const novasHoje = todasAsPalavras.filter((p) => criadaHoje(p.criadoEm, dia)).length;
    const base =
      consulta.trim() && !vazio ? `${n} de ${todasAsPalavras.length} ${todasAsPalavras.length === 1 ? 'palavra' : 'palavras'}` : `${n} ${n === 1 ? 'palavra' : 'palavras'}`;
    contador.textContent = novasHoje > 0 && !consulta.trim() ? `${base} · ${novasHoje} ${novasHoje === 1 ? 'nova' : 'novas'} hoje` : base;
    notaAuto.hidden = !prefs.palavrasAuto;
    desenharFaixa(dia);

    lista.replaceChildren(...itens.map(linha));
    lista.hidden = itens.length === 0;
    nada.hidden = !(vazio || semResultado);
    if (vazio) {
      nada.replaceChildren(
        h('div', { class: 'bmk' }, icone('bm')),
        h('h2', null, 'As palavras que você salvar aparecem aqui'),
        h(
          'p',
          null,
          prefs.palavrasAuto
            ? 'Cada trecho explicado no Chat ou na Conversa entra aqui sozinho. Você pode tirar o que não quiser.'
            : 'No Chat, toque no marcador ao lado de um trecho ou exemplo para guardá-lo e ouvir quando quiser.',
        ),
      );
    } else if (semResultado) {
      nada.replaceChildren(
        h('div', { class: 'bmk' }, icone('srch')),
        h('h2', null, 'Nada encontrado'),
        h('p', null, `Nenhuma palavra salva combina com “${consulta.trim()}”.`),
      );
    }
    // O botão de áudio de cada linha acompanha a fala em andamento.
    if (player.tocandoId) {
      for (const b of lista.querySelectorAll<HTMLButtonElement>('button[data-audio-id]')) {
        if (b.dataset.audioId === player.tocandoId) {
          b.classList.add('tocando');
          const svg = b.querySelector('svg');
          if (svg) trocarIcone(svg, 'stop');
        }
      }
    }
  }
  palavras.aoMudar(desenhar);
  prefs.aoMudar(desenhar);

  /** Faixa do topo: quantas palavras vencem hoje e o botão de revisar (ou quando volta a ter). */
  function desenharFaixa(dia: string): void {
    const devidas = vencidasHoje(palavras.itens, dia);
    faixa.hidden = palavras.itens.length === 0;
    faixa.classList.toggle('vazia', devidas.length === 0);
    if (devidas.length > 0) {
      const minutos = Math.max(1, Math.round(devidas.length * 0.5));
      faixa.replaceChildren(
        h(
          'div',
          { class: 'rev-faixa-t' },
          h('b', null, `${devidas.length} ${devidas.length === 1 ? 'palavra' : 'palavras'} para revisar hoje`),
          h('span', null, `cerca de ${minutos} ${minutos === 1 ? 'minuto' : 'minutos'}`),
        ),
        h(
          'button',
          {
            class: 'rev-botao',
            type: 'button',
            onclick: () =>
              comecarRevisao(
                [...devidas]
                  .sort((a, b) => a.revisao.proxima.localeCompare(b.revisao.proxima) || a.criadoEm.localeCompare(b.criadoEm))
                  .map((p) => p.id),
              ),
          },
          `Revisar (${devidas.length})`,
        ),
      );
    } else {
      const prox = proximaRevisao(palavras.itens, dia);
      faixa.replaceChildren(
        h('div', { class: 'rev-faixa-t' }, h('b', null, 'Nada para revisar hoje'), prox ? h('span', null, `Próxima revisão: ${textoProximaRevisao(prox.dias)}`) : null),
      );
    }
  }

  function mostrarBotaoTodas(lendo: boolean): void {
    trocarIcone(iconeTodas, lendo ? 'stop' : 'play');
    rotuloTodas.textContent = lendo ? 'Parar' : 'Ouvir todas';
    todas.setAttribute('aria-pressed', String(lendo));
  }

  /** Fala os termos da lista (a que está na tela, já filtrada) um depois do outro. */
  async function alternarTodas(): Promise<void> {
    if (lendoTodas) {
      lendoTodas = false;
      player.parar();
      mostrarBotaoTodas(false);
      return;
    }
    const fila = visiveis();
    if (fila.length === 0) return;
    lendoTodas = true;
    mostrarBotaoTodas(true);
    for (const item of fila) {
      if (!lendoTodas) break;
      const r = await player.tocar(`pal:${item.id}`, item.termo);
      if (r.resultado === 'erro') {
        avisar(r.mensagem ?? 'Não consegui tocar o áudio.');
        break;
      }
      // Cancelado por outro áudio (ou pelo botão Parar): a fila para.
      if (r.resultado !== 'ok' || !lendoTodas) break;
      await new Promise((ok) => setTimeout(ok, (configStore.dados?.pausaTodas ?? 0.25) * 1000));
    }
    lendoTodas = false;
    mostrarBotaoTodas(false);
  }

  desenhar();
  return {
    el,
    ativar: () => {
      el.hidden = false;
      // Voltar à aba com a revisão aberta continua de onde parou; senão, mostra a lista.
      if (revisao.el.hidden) desenhar();
    },
    desativar: () => {
      el.hidden = true;
      if (lendoTodas) void alternarTodas();
    },
  };
}
