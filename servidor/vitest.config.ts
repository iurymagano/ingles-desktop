import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    // Os arquivos de ../src (tutor e contrato) importam estes pacotes. Sem isto, eles seriam procurados
    // no node_modules da pasta de cima (quando existe, com outra versão); aqui todos usam o do servidor.
    dedupe: ['@anthropic-ai/sdk', 'zod'],
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    testTimeout: 20_000,
  },
});
