import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { type ElectronApplication, type Page, _electron as electron } from '@playwright/test';
import type { Bandeja } from '../../src/main/bandeja';
import type { ConfigMain } from '../../src/main/config';
import type { Janelas } from '../../src/main/janelas';

export const RAIZ = resolve(__dirname, '../..');

export interface Sessao {
  app: ElectronApplication;
  dados: string;
  chat: Page;
  /** Fecha o app e apaga a pasta de dados. */
  encerrar(): Promise<void>;
}

type Env = Record<string, string>;

/** Abre o app construído (out/) com tutor e voz falsos e uma pasta de dados só dele. */
export async function abrirApp(extra: Env = {}): Promise<Sessao> {
  const dados = mkdtempSync(join(tmpdir(), 'ingles-e2e-'));
  const app = await electron.launch({
    args: [RAIZ],
    cwd: RAIZ,
    env: {
      ...(process.env as Env),
      INGLES_TESTE: '1',
      INGLES_TUTOR: 'falso',
      INGLES_VOZ: 'falsa',
      INGLES_COFRE: 'falso',
      INGLES_USERDATA: dados,
      // Nada do ambiente de quem roda os testes pode vazar para dentro do app.
      ANTHROPIC_API_KEY: '',
      AI_MODEL: '',
      FISH_API_KEY: '',
      FISH_VOICE_ID: '',
      ...extra,
    },
  });
  const chat = await paginaDe(app, '/chat/');
  await chat.waitForSelector('#aba-chat');
  return {
    app,
    dados,
    chat,
    async encerrar() {
      await app.close().catch(() => undefined);
      rmSync(dados, { recursive: true, force: true });
    },
  };
}

/** Acha (esperando, se preciso) a janela cuja página tem este trecho na URL. */
export async function paginaDe(app: ElectronApplication, trecho: string): Promise<Page> {
  const limite = Date.now() + 15_000;
  while (Date.now() < limite) {
    const achada = app.windows().find((p) => !p.isClosed() && p.url().includes(trecho));
    if (achada) return achada;
    await new Promise((ok) => setTimeout(ok, 100));
  }
  throw new Error(`A janela ${trecho} não abriu a tempo.`);
}

export interface Ganchos {
  janelas: Janelas;
  bandeja: Bandeja;
  config: ConfigMain;
}

export function lerJsonDe(dir: string, arquivo: string): unknown {
  return JSON.parse(readFileSync(join(dir, arquivo), 'utf8'));
}
