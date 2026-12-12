import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';

/** Com INGLES_PRINTS=<pasta> os testes salvam capturas da tela ali (para revisão visual). Sem ela, não fazem nada. */
export async function print(pagina: Page, nome: string): Promise<void> {
  const pasta = process.env.INGLES_PRINTS;
  if (!pasta) return;
  mkdirSync(pasta, { recursive: true });
  await pagina.waitForTimeout(350); // deixa as transições (aba, painel) terminarem
  await pagina.screenshot({ path: join(pasta, `${nome}.png`) });
}
