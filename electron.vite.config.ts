import { resolve } from 'node:path';
import { defineConfig } from 'electron-vite';
import type { Plugin } from 'vite';

// CSP restrita nas páginas do renderer. Em desenvolvimento o Vite precisa do WebSocket do HMR
// e injeta CSS em <style>; no pacote final nada disso é permitido.
const CSP_PRODUCAO = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "media-src blob:",
  "connect-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

const CSP_DESENVOLVIMENTO = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "media-src blob:",
  "connect-src 'self' ws://localhost:* http://localhost:*",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

function csp(): Plugin {
  return {
    name: 'ingles-csp',
    transformIndexHtml: {
      order: 'pre',
      handler(html, ctx) {
        const politica = ctx.server ? CSP_DESENVOLVIMENTO : CSP_PRODUCAO;
        return html.replace('<!--CSP-->', `<meta http-equiv="Content-Security-Policy" content="${politica}" />`);
      },
    },
  };
}

/**
 * Endereço do servidor da conta no app empacotado: vem de INGLES_SERVIDOR_URL_BUILD na hora do build.
 * Sem a variável, fica o endereço provisório (a conta não funciona até alguém definir o de verdade).
 */
function servidorDeProducao(): string {
  const url = process.env.INGLES_SERVIDOR_URL_BUILD?.trim();
  if (!url) return 'https://servidor.ingles-desktop.invalid';
  if (!/^https:\/\/[^\s/]+(\/[^\s]*)?$/.test(url)) {
    throw new Error('INGLES_SERVIDOR_URL_BUILD precisa ser um endereço https (ex.: https://api.exemplo.com).');
  }
  return url;
}

export default defineConfig({
  main: {
    define: { __SERVIDOR_URL_PRODUCAO__: JSON.stringify(servidorDeProducao()) },
    build: {
      rollupOptions: { input: { index: resolve('src/main/index.ts') } },
    },
  },
  preload: {
    build: {
      rollupOptions: { input: { index: resolve('src/preload/index.ts') } },
    },
  },
  renderer: {
    root: resolve('src/renderer'),
    plugins: [csp()],
    build: {
      rollupOptions: {
        input: {
          chat: resolve('src/renderer/chat/index.html'),
          orbe: resolve('src/renderer/orbe/index.html'),
          prefs: resolve('src/renderer/prefs/index.html'),
        },
      },
    },
  },
});
