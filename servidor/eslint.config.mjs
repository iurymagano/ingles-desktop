// O lint da raiz (`npm run lint`) também passa por aqui: o ESLint usa a configuração mais próxima do arquivo.
// Mesmas regras da raiz; a diferença é ignorar o que o build gera.
import rotas from '../eslint.config.mjs';

export default [{ ignores: ['.vercel/**', 'node_modules/**'] }, ...rotas];
