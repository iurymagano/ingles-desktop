import { h } from './dom';

let el: HTMLElement | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;

/** Aviso curto e discreto no pé da janela (some sozinho). */
export function avisar(texto: string, ms = 4500): void {
  if (!el) {
    el = h('div', { class: 'aviso', role: 'status', 'aria-live': 'polite', hidden: true });
    document.body.appendChild(el);
  }
  el.textContent = texto;
  el.hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => {
    if (el) el.hidden = true;
  }, ms);
}
