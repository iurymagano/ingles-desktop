export type Filho = Node | string | number | null | undefined | false;
type Props = Record<string, unknown>;

export function anexar(pai: Node, filhos: readonly Filho[]): void {
  for (const f of filhos) {
    if (f === null || f === undefined || f === false) continue;
    pai.appendChild(typeof f === 'object' ? f : document.createTextNode(String(f)));
  }
}

/**
 * Cria um elemento. `class` vira className, `onclick`/`oninput`... viram ouvintes e o resto vira
 * atributo. Textos entram sempre como texto (nunca como HTML).
 */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Props | null = null,
  ...filhos: Filho[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') el.className = String(v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener);
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, String(v));
    }
  }
  anexar(el, filhos);
  return el;
}

export function limpar(el: Element): void {
  el.replaceChildren();
}
