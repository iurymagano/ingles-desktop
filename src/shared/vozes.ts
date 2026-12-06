// Escolha da voz em inglês do navegador (speechSynthesis). Pura, para o renderer e os testes.
import type { Plataforma } from './tipos';

/** Prefere vozes naturais em inglês: Samantha/Ava no mac, "Online (Natural)" no Windows. */
export interface VozNavegador {
  name: string;
  lang: string;
  localService?: boolean;
}

export function pontuarVozEn(v: VozNavegador, plataforma: Plataforma): number {
  const lang = v.lang.replace('_', '-').toLowerCase();
  if (!lang.startsWith('en')) return -1;
  let pontos = lang === 'en-us' ? 30 : lang === 'en-gb' ? 25 : 10;
  const nome = v.name.toLowerCase();
  if (plataforma === 'darwin') {
    if (/\b(samantha|ava)\b/.test(nome)) pontos += 40;
    else if (/\b(allison|susan|serena|daniel|karen)\b/.test(nome)) pontos += 15;
    if (/(premium|enhanced|aprimorad)/.test(nome)) pontos += 5;
  } else if (plataforma === 'win32') {
    if (/online \(natural\)/.test(nome)) pontos += 50;
    else if (/\b(aria|jenny|guy)\b/.test(nome)) pontos += 30;
    else if (/\b(zira|david)\b/.test(nome)) pontos += 10;
  } else if (/google/.test(nome)) {
    pontos += 10;
  }
  return pontos;
}

export function escolherVozNavegador<T extends VozNavegador>(vozes: readonly T[], plataforma: Plataforma): T | null {
  let melhor: T | null = null;
  let melhorPontos = -1;
  for (const v of vozes) {
    const p = pontuarVozEn(v, plataforma);
    if (p > melhorPontos) {
      melhor = v;
      melhorPontos = p;
    }
  }
  return melhor;
}

/** Vozes do Kokoro que acompanham o app (os arquivos de voz vêm dentro do pacote). */
export const VOZES_KOKORO: ReadonlyArray<{ id: string; rotulo: string }> = [
  { id: 'af_heart', rotulo: 'Heart (feminina, EUA)' },
  { id: 'am_michael', rotulo: 'Michael (masculina, EUA)' },
  { id: 'bf_emma', rotulo: 'Emma (feminina, Reino Unido)' },
  { id: 'bm_george', rotulo: 'George (masculina, Reino Unido)' },
];

export const VELOCIDADE_MIN = 0.7;
export const VELOCIDADE_MAX = 1.3;
