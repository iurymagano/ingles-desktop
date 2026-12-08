import { defineConfig } from '@playwright/test';

// Os testes nunca podem aparecer na tela de quem roda: o app abre em modo oculto (janelas fora da tela, sem foco,
// sem ícone na bandeja). Quem lança o Electron por conta própria herda esta variável. 0 desliga, só para depurar.
process.env.INGLES_TESTE_OCULTO ??= '1';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 45_000,
  expect: { timeout: 8_000 },
  workers: 1,
  fullyParallel: false,
  reporter: [['list']],
  use: { trace: 'retain-on-failure' },
});
