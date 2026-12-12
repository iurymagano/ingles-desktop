export interface Retangulo {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Ponto {
  x: number;
  y: number;
}

export const TAMANHO_BOLINHA = 56;
export const MARGEM_BOLINHA = 16;
export const TAMANHO_CHAT = { width: 400, height: 640 } as const;

/** Canto inferior direito da área útil (sem barra de menus/dock), com margem. */
export function posicaoPadraoBolinha(area: Retangulo, tamanho = TAMANHO_BOLINHA, margem = MARGEM_BOLINHA): Ponto {
  return {
    x: Math.round(area.x + area.width - tamanho - margem),
    y: Math.round(area.y + area.height - tamanho - margem),
  };
}

/** Perto do canto superior direito, onde fica o ícone da barra de menus. */
export function posicaoPadraoChat(area: Retangulo, largura: number, altura: number): Ponto {
  return {
    x: Math.round(area.x + area.width - largura - 16),
    y: Math.round(area.y + 8 + Math.max(0, Math.min(40, area.height - altura - 16))),
  };
}

function intersecao(a: Retangulo, b: Retangulo): number {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/**
 * A janela só mantém a posição lembrada se uma boa parte dela ainda estiver em algum monitor
 * (monitor desligado ou resolução trocada). Caso contrário devolve null e quem chama usa o padrão.
 */
export function posicaoSeVisivel(guardada: Retangulo, areas: readonly Retangulo[]): Retangulo | null {
  const total = guardada.width * guardada.height;
  if (total <= 0) return null;
  for (const area of areas) {
    if (intersecao(guardada, area) >= total * 0.5) return guardada;
  }
  return null;
}

/** Mantém a janela inteira dentro da área útil mais próxima (usado ao arrastar a bolinha). */
export function ficarDentro(r: Retangulo, area: Retangulo): Retangulo {
  return {
    ...r,
    x: Math.round(Math.min(Math.max(r.x, area.x), area.x + area.width - r.width)),
    y: Math.round(Math.min(Math.max(r.y, area.y), area.y + area.height - r.height)),
  };
}
