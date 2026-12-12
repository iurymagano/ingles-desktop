// Remove qualquer coisa que se pareça com segredo antes de logar ou mostrar um erro.

const PADROES: Array<[RegExp, string]> = [
  [/sk-ant-[A-Za-z0-9_-]{6,}/g, 'sk-ant-***'],
  [/\bsk-[A-Za-z0-9_-]{16,}/g, 'sk-***'],
  [/(Bearer\s+)[A-Za-z0-9._~+/=-]{6,}/gi, '$1***'],
  // token de sessão da conta (JWT) e campos com nome de token
  [/\beyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]*/g, 'jwt-***'],
  [/((?:access_?token|refresh_?token|token(?:Acesso|Renovacao))["']?\s*[:=]\s*["']?)[^\s"',}&]{6,}/gi, '$1***'],
  [/((?:x-api-key|authorization|api[_-]?key)["']?\s*[:=]\s*["']?)[^\s"',}]{4,}/gi, '$1***'],
  [/((?:ANTHROPIC_API_KEY|FISH_API_KEY|FISH_VOICE_ID)\s*=\s*)\S+/g, '$1***'],
  // tokens longos soltos (hex/base64/uuid sem hífens) que sobrarem
  [/\b[A-Za-z0-9_-]{40,}\b/g, '***'],
  [/\b[0-9a-f]{32}\b/gi, '***'],
];

/** Mantém o contrato "nunca vazar": segredos conhecidos em tempo de execução também são mascarados. */
const conhecidos = new Set<string>();

export function registrarSegredo(valor: string | null | undefined): void {
  const v = valor?.trim();
  if (v && v.length >= 6) conhecidos.add(v);
}

export function esquecerSegredos(): void {
  conhecidos.clear();
}

export function sanitizar(texto: string): string {
  let saida = texto;
  for (const segredo of conhecidos) {
    saida = saida.split(segredo).join('***');
  }
  for (const [padrao, troca] of PADROES) {
    saida = saida.replace(padrao, troca);
  }
  return saida;
}

/**
 * Resumo seguro de um erro qualquer para log. Erros HTTP do SDK (que têm status) só mostram
 * classe, status e o tipo do erro, nunca a mensagem, que costuma carregar o corpo bruto da resposta.
 */
export function resumoSeguroDeErro(erro: unknown): string {
  if (erro instanceof Error) {
    const status = (erro as { status?: unknown }).status;
    if (typeof status === 'number') {
      const tipo = (erro as { type?: unknown }).type;
      const sufixo = typeof tipo === 'string' ? ` tipo=${tipo.replace(/[^\w.-]/g, '').slice(0, 40)}` : '';
      return `${erro.name} status=${status}${sufixo}`;
    }
    return sanitizar(`${erro.name}: ${erro.message}`).slice(0, 300);
  }
  return sanitizar(String(erro)).slice(0, 300);
}
