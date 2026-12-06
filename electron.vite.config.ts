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

export default defineConfig({
  main: {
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
