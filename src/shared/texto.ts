import type { ItemPalavra } from './tipos';

/**
 * Chave de comparação de um termo salvo: ignora maiúsculas, espaços repetidos, aspas e
 * pontuação no fim ("Nice to meet you." e "nice to  meet you" são o mesmo termo).
 */
export function chaveDoTermo(termo: string): string {
  return termo
    .normalize('NFC')
    .replace(/[‘’ʼ]/g, "'")
    .replace(/[“”]/g, '"')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^["'([]+/, '')
    .replace(/["')\].,;:!?…\s]+$/u, '')
    .trim();
}

/** Para busca: sem acentos, minúsculo, espaços normalizados. */
export function normalizarBusca(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[‘’ʼ]/g, "'")
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function filtrarPalavras(itens: readonly ItemPalavra[], consulta: string): ItemPalavra[] {
  const q = normalizarBusca(consulta);
  if (!q) return [...itens];
  return itens.filter((i) => normalizarBusca(`${i.termo} ${i.traducao} ${i.fraseOrigem}`).includes(q));
}
