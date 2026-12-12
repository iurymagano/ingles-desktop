export interface PedacoTexto {
  texto: string;
  negrito: boolean;
}

/**
 * Divide um texto que usa `**termo**` para destacar termos em pedaços simples e pedaços em negrito.
 * Serve para o texto do tutor: a tela monta `<b>` com os pedaços, nunca interpreta o texto como HTML.
 * Marcação que não fechou (um `**` solto) vira texto comum, sem os asteriscos; pedaços vazios somem.
 */
export function partirNegrito(texto: string): PedacoTexto[] {
  const partes = texto.split('**');
  // Número ímpar de marcadores: o último abre e nunca fecha; cola o resto ao pedaço anterior, como texto comum.
  if (partes.length % 2 === 0) {
    const resto = partes.pop() ?? '';
    partes[partes.length - 1] = (partes[partes.length - 1] ?? '') + resto;
  }
  const saida: PedacoTexto[] = [];
  partes.forEach((p, i) => {
    if (p) saida.push({ texto: p, negrito: i % 2 === 1 });
  });
  return saida;
}
