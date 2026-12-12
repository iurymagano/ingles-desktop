// Endereços: o do servidor (onde vão os tokens) e o da página de pagamento (que abre no navegador).

/** Endereço de produção, trocado no build por `INGLES_SERVIDOR_URL_BUILD` (veja electron.vite.config.ts). */
export const SERVIDOR_PLACEHOLDER = 'https://servidor.ingles-desktop.invalid';

const HOSTS_LOCAIS = new Set(['localhost', '127.0.0.1', '[::1]']);

function lerUrl(texto: string): URL | null {
  try {
    return new URL(texto.trim());
  } catch {
    return null;
  }
}

/** https sempre; http só para a própria máquina (servidor local de desenvolvimento e de teste). Nunca com usuário e senha. */
export function urlPermitida(texto: string, permitirLocal: boolean): URL | null {
  const url = lerUrl(texto);
  if (!url || url.username || url.password) return null;
  if (url.protocol === 'https:') return url;
  if (url.protocol === 'http:' && permitirLocal && HOSTS_LOCAIS.has(url.hostname)) return url;
  return null;
}

/**
 * Base do servidor: `INGLES_SERVIDOR_URL` se for um endereço aceitável, senão o de produção do build.
 * O token da conta nunca vai em http puro para fora da própria máquina, nem que a variável peça.
 */
export function urlDoServidor(env: NodeJS.ProcessEnv, producao: string = SERVIDOR_PLACEHOLDER): string {
  const pedida = env.INGLES_SERVIDOR_URL?.trim();
  if (pedida) {
    const url = urlPermitida(pedida, true);
    if (url) return url.origin + url.pathname.replace(/\/+$/, '');
    console.warn('[conta] INGLES_SERVIDOR_URL ignorada: use https (ou http só em localhost).');
  }
  return producao.replace(/\/+$/, '');
}
