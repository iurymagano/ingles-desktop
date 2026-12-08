import type { MudancaTexto } from './tipos';

export interface Segmento {
  texto: string;
  /** Trecho que veio de uma mudança (aparece destacado). */
  novo: boolean;
}

/**
 * Quebra o texto corrigido em pedaços, marcando onde ficou o "depois" de cada mudança, na
 * ordem em que aparecem. Mudança que não é achada no texto só não é destacada.
 */
export function segmentarCorrecao(texto: string, mudancas: readonly MudancaTexto[]): Segmento[] {
  const segmentos: Segmento[] = [];
  let pos = 0;
  for (const m of mudancas) {
    const i = m.depois ? texto.indexOf(m.depois, pos) : -1;
    if (i < 0) continue;
    if (i > pos) segmentos.push({ texto: texto.slice(pos, i), novo: false });
    segmentos.push({ texto: m.depois, novo: true });
    pos = i + m.depois.length;
  }
  if (pos < texto.length) segmentos.push({ texto: texto.slice(pos), novo: false });
  return segmentos;
}
