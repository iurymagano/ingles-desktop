import type { Trecho } from '../../shared/tipos';
import { botaoAudio } from '../comum/botao-audio';
import { botaoMicrofone } from '../comum/controle-microfone';
import { botaoRepetir } from '../comum/controle-repetir';
import { h } from '../comum/dom';
import { botaoMarcador } from './marcador';

/**
 * Uma linha de trecho: "termo = tradução", a pronúncia (sílaba forte em maiúsculas) e a dica
 * para brasileiros quando houver, com o marcador, o microfone, o repetir e o áudio ao lado.
 * A dica do tutor já está aqui na linha: o resultado do microfone não repete o que ela diz.
 */
export function linhaTrecho(t: Trecho, idAudio: string, fraseOrigem: string): HTMLElement {
  return h(
    'div',
    { class: 'part' },
    h(
      'div',
      { class: 'part-t' },
      h('b', { lang: 'en' }, t.en),
      ' ',
      h('em', null, `= ${t.pt}`),
      t.nota ? h('small', { class: 'nota' }, t.nota) : null,
      t.silaba_forte ? h('span', { class: 'pron', lang: 'en', title: 'Sílaba forte em maiúsculas' }, t.silaba_forte) : null,
      t.dica_br ? h('span', { class: 'dica-br' }, `dica: ${t.dica_br}`) : null,
    ),
    h(
      'div',
      { class: 'acts' },
      botaoMarcador(t.en, t.pt, fraseOrigem),
      botaoMicrofone(idAudio, t.en, { dicaDoTutor: t.dica_br }),
      botaoRepetir(idAudio, t.en),
      botaoAudio(idAudio, t.en, `Ouvir: ${t.en}`),
    ),
  );
}

/** As dicas do tutor dos trechos, juntas: o microfone da frase inteira não repete o que elas já dizem. */
export function dicasDosTrechos(trechos: readonly Trecho[]): string {
  return trechos.map((t) => t.dica_br ?? '').filter(Boolean).join(' ');
}
