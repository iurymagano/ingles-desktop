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

/** `INGLES_SERVIDOR_URL` só vale em desenvolvimento e no modo de teste (INGLES_TESTE=1); o app instalado usa o endereço do build. */
export function podeTrocarServidor(env: NodeJS.ProcessEnv, empacotado: boolean): boolean {
  return !empacotado || env.INGLES_TESTE === '1';
}

/**
 * Base do servidor: `INGLES_SERVIDOR_URL` (só fora do app instalado: desenvolvimento e teste) se for um endereço
 * aceitável, senão o de produção do build. Assim, no app instalado, uma variável de ambiente não manda o token da
 * conta para outro servidor. O token também nunca vai em http puro para fora da própria máquina, nem que a variável peça.
 */
export function urlDoServidor(env: NodeJS.ProcessEnv, producao: string = SERVIDOR_PLACEHOLDER, empacotado = true): string {
  const pedida = env.INGLES_SERVIDOR_URL?.trim();
  if (pedida) {
    if (!podeTrocarServidor(env, empacotado)) {
      console.warn('[conta] INGLES_SERVIDOR_URL ignorada: o app instalado usa o servidor do build.');
    } else {
      const url = urlPermitida(pedida, true);
      if (url) return url.origin + url.pathname.replace(/\/+$/, '');
      console.warn('[conta] INGLES_SERVIDOR_URL ignorada: use https (ou http só em localhost).');
    }
  }
  return producao.replace(/\/+$/, '');
}
