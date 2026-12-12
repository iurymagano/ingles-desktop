import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { type ElectronApplication, type Page, _electron as electron } from '@playwright/test';
import type { Bandeja } from '../../src/main/bandeja';
import type { Atualizador } from '../../src/main/atualizar';
import type { AutoUpdaterFalso } from '../../src/main/atualizar-falso';
import type { ConfigMain } from '../../src/main/config';
import type { ServicoConta } from '../../src/main/conta/servico';
import type { Janelas } from '../../src/main/janelas';

export const RAIZ = resolve(__dirname, '../..');

/**
 * Por padrão testa o app construído em out/. Com INGLES_EXECUTAVEL (caminho do binário gerado
 * pelo `npm run pack`), testa o app empacotado de verdade.
 */
export function lancamento(): { args?: string[]; executablePath?: string; cwd: string } {
  const executavel = process.env.INGLES_EXECUTAVEL;
  return executavel ? { executablePath: executavel, cwd: RAIZ } : { args: [RAIZ], cwd: RAIZ };
}

export interface Sessao {
  app: ElectronApplication;
  dados: string;
  chat: Page;
  /** Fecha o app e apaga a pasta de dados. */
  encerrar(): Promise<void>;
}

type Env = Record<string, string>;

/**
 * Ambiente de todo app aberto pelos testes: tutor, voz e cofre falsos, pasta de dados própria e,
 * por padrão, MODO OCULTO (janelas fora da tela, sem foco, sem ícone na bandeja): rodar o e2e nunca
 * aparece nem rouba o foco de quem está usando o computador. INGLES_TESTE_OCULTO=0 desliga, só para depurar.
 */
export function ambienteDeTeste(dados: string, extra: Env = {}): Env {
  return {
    ...(process.env as Env),
    INGLES_TESTE: '1',
    INGLES_TESTE_OCULTO: process.env.INGLES_TESTE_OCULTO ?? '1',
    INGLES_TUTOR: 'falso',
    INGLES_VOZ: 'falsa',
    INGLES_COFRE: 'falso',
    INGLES_USERDATA: dados,
    // Servidor e atualização: nada do ambiente de quem roda os testes decide para onde o app fala.
    INGLES_SERVIDOR_URL: '',
    INGLES_ATUALIZAR_MODO: '',
    // Nada do ambiente de quem roda os testes pode vazar para dentro do app.
    ANTHROPIC_API_KEY: '',
    AI_MODEL: '',
    FISH_API_KEY: '',
    FISH_VOICE_ID: '',
    ...extra,
  };
}

/** Abre o app construído (out/) com tutor e voz falsos e uma pasta de dados só dele. */
export async function abrirApp(extra: Env = {}): Promise<Sessao> {
  const dados = mkdtempSync(join(tmpdir(), 'ingles-e2e-'));
  const app = await electron.launch({ ...lancamento(), env: ambienteDeTeste(dados, extra) });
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

/**
 * Espera a bolinha aparecer de verdade. A página dela já existe antes: o main só mostra a janela no
 * `ready-to-show`, e sob carga isso chega depois do que o teste lê (era a instabilidade de bolinha-bandeja).
 */
export async function esperarBolinhaVisivel(app: ElectronApplication): Promise<void> {
  const limite = Date.now() + 15_000;
  while (Date.now() < limite) {
    const visivel = await app.evaluate(() => (globalThis as unknown as { __ingles: Ganchos }).__ingles.janelas.janelaOrbe?.isVisible() ?? false);
    if (visivel) return;
    await new Promise((ok) => setTimeout(ok, 50));
  }
  throw new Error('A bolinha não ficou visível a tempo.');
}

export interface Ganchos {
  janelas: Janelas;
  bandeja: Bandeja;
  config: ConfigMain;
  conta: { servico: ServicoConta; urlsAbertas: string[] };
  atualizacao: { atualizador: Atualizador; falso: AutoUpdaterFalso };
}

export function lerJsonDe(dir: string, arquivo: string): unknown {
  return JSON.parse(readFileSync(join(dir, arquivo), 'utf8'));
}
