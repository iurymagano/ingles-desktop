/**
 * Ações de conta que as peças do chat (cartão de limite, erro "precisa entrar") pedem à janela sem conhecê-la.
 * O main.ts do chat registra as de verdade ao montar a tela.
 */
export interface Navegacao {
  /** Sobe a folha "Escolha seu plano". `abridor` recebe o foco de volta ao fechar. */
  abrirPlanos(abridor: HTMLElement | null): void;
  /** Troca a aba pelo painel "Entrar". */
  entrar(): void;
}

const vazia: Navegacao = { abrirPlanos: () => undefined, entrar: () => undefined };

export const navegacao: Navegacao = { ...vazia };

export function registrarNavegacao(n: Navegacao): void {
  Object.assign(navegacao, n);
}
