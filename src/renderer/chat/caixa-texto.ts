/** Altura máxima da caixa de texto; passando disso ela rola por dentro. */
export const ALTURA_MAX_CAIXA = 120;

/**
 * Ajusta a altura da caixa ao texto. Vazia, volta para a altura da folha de estilo (uma linha exata): medir o
 * `scrollHeight` com o placeholder na tela arredondava para mais e fazia a caixa rolar sozinha. A barra de rolagem
 * (classe `rola`) só aparece quando o texto passa da altura máxima.
 */
export function ajustarAlturaCaixa(caixa: HTMLTextAreaElement): void {
  if (caixa.value === '') {
    caixa.style.height = '';
    caixa.classList.remove('rola');
    return;
  }
  caixa.style.height = 'auto';
  const total = caixa.scrollHeight;
  caixa.style.height = `${Math.min(total, ALTURA_MAX_CAIXA)}px`;
  caixa.classList.toggle('rola', total > ALTURA_MAX_CAIXA);
}
