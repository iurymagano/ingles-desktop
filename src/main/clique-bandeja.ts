/**
 * O que o clique esquerdo no ícone da bandeja faz em cada sistema:
 *  - macOS e Linux: abre o menu (é o costume desses sistemas, e no Linux o clique nem sempre chega);
 *  - Windows: alterna o chat, e o botão direito abre o menu.
 */
export type CliqueDaBandeja = 'menu' | 'alternar-chat';

export function cliqueDaBandeja(plataforma: NodeJS.Platform): CliqueDaBandeja {
  return plataforma === 'win32' ? 'alternar-chat' : 'menu';
}
