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

/**
 * Vozes naturais que acompanham o app (os arquivos de voz vêm dentro do pacote). O `id` é o nome técnico
 * (fica em código, config e logs); o `rotulo` é o que aparece na tela, sem nome de motor nem de voz.
 */
export const VOZES_KOKORO: ReadonlyArray<{ id: string; rotulo: string }> = [
  { id: 'af_heart', rotulo: 'Feminina americana' },
  { id: 'am_michael', rotulo: 'Masculina americana' },
  { id: 'bf_emma', rotulo: 'Feminina britânica' },
  { id: 'bm_george', rotulo: 'Masculina britânica' },
];

export const VELOCIDADE_MIN = 0.5;
export const VELOCIDADE_MAX = 1.25;
/** Para quem nunca mexeu: um pouco mais devagar que o normal, bom para ouvir cada som. */
export const VELOCIDADE_PADRAO = 0.85;

export const PRESETS_VELOCIDADE: ReadonlyArray<{ rotulo: string; valor: number }> = [
  { rotulo: 'Bem devagar', valor: 0.6 },
  { rotulo: 'Devagar', valor: 0.75 },
  { rotulo: 'Normal', valor: 0.9 },
  { rotulo: 'Natural', valor: 1 },
];

/** Pausa entre os itens do "Ouvir todas", em segundos. */
export const PAUSA_TODAS_MIN = 0;
export const PAUSA_TODAS_MAX = 3;
export const PAUSA_TODAS_PADRAO = 0.25;

/** "0,85x": vírgula, uma casa (0,9x e 1,0x) ou duas quando precisa (0,85x). */
export function textoVelocidade(v: number): string {
  const centesimos = Math.round(v * 100);
  const casas = centesimos % 10 === 0 ? 1 : 2;
  return `${(centesimos / 100).toFixed(casas).replace('.', ',')}x`;
}

/** "0,5 s", "1 s", "2,5 s" (ou "sem pausa"). */
export function textoPausa(segundos: number): string {
  if (segundos <= 0) return 'sem pausa';
  return `${String(Math.round(segundos * 100) / 100).replace('.', ',')} s`;
}
