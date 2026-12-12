import { expect, test } from '@playwright/test';
import type { EstadoAtualizacao } from '../../src/shared/atualizacao';
import { abrirApp, type Ganchos, type Sessao } from './app';

// Atualização do app pela ponte e pelo menu da bandeja, nas duas variantes:
// Mac sem assinatura (só avisa e abre a página de download) e Windows/Linux (baixa e reinicia).
// O atualizador de verdade fica desligado nos testes: quem dispara os eventos é o AutoUpdaterFalso.

type G = { __ingles: Ganchos };
let s: Sessao;
test.afterEach(async () => {
  await s?.encerrar();
});

const estado = (): Promise<EstadoAtualizacao> =>
  s.chat.evaluate(() => (globalThis as unknown as { ingles: { atualizacao: { obter(): Promise<EstadoAtualizacao> } } }).ingles.atualizacao.obter());
const executar = (): Promise<void> =>
  s.chat.evaluate(() => (globalThis as unknown as { ingles: { atualizacao: { executar(): Promise<void> } } }).ingles.atualizacao.executar());
const itensDoMenu = (): Promise<string[]> => s.app.evaluate(() => (globalThis as unknown as G).__ingles.bandeja.itensVisiveis().map((i) => i.label));
const primeiroItem = (): Promise<{ label: string; enabled: boolean }> =>
  s.app.evaluate(() => {
    const i = (globalThis as unknown as G).__ingles.bandeja.itensVisiveis()[0]!;
    return { label: i.label, enabled: i.enabled };
  });
const emitir = (evento: 'update-available' | 'update-downloaded', versao: string): Promise<void> =>
  s.app.evaluate((_, [e, v]) => (globalThis as unknown as { __ingles: { atualizacao: { falso: { emitir(e: string, v: string): void } } } }).__ingles.atualizacao.falso.emitir(e as string, v as string), [evento, versao]);

test('sem versão nova: nada de aviso no menu nem na ponte', async () => {
  s = await abrirApp();
  expect(await estado()).toEqual({ tipo: 'nenhuma', versao: null, rotulo: null });
  expect((await itensDoMenu())[0]).toBe('Abrir chat');
});

test('Mac sem assinatura: avisa "Baixar a versão X" e o clique abre a página das versões, sem instalar nada', async () => {
  s = await abrirApp({ INGLES_ATUALIZAR_MODO: 'so-avisar' });
  await emitir('update-available', '1.2.0');
  await expect.poll(estado).toEqual({ tipo: 'baixar', versao: '1.2.0', rotulo: 'Baixar a versão 1.2.0' });
  expect((await itensDoMenu()).slice(0, 2)).toEqual(['Baixar a versão 1.2.0', '']);

  await executar();
  expect(await s.app.evaluate(() => (globalThis as unknown as G).__ingles.conta.urlsAbertas)).toEqual(['https://github.com/iurymagano/ingles-desktop/releases/latest']);
  expect(await s.app.evaluate(() => (globalThis as unknown as { __ingles: { atualizacao: { falso: { instalacoes: unknown[] } } } }).__ingles.atualizacao.falso.instalacoes)).toEqual([]);
});

test('Windows e Linux: baixa em segundo plano e oferece "Reiniciar para atualizar"; o clique instala', async () => {
  s = await abrirApp({ INGLES_ATUALIZAR_MODO: 'completo' });
  await emitir('update-available', '1.2.0');
  // Durante o download o menu mostra "Baixando a versão 1.2.0…", desligado.
  await expect.poll(estado).toEqual({ tipo: 'baixando', versao: '1.2.0', rotulo: 'Baixando a versão 1.2.0…' });
  expect(await primeiroItem()).toEqual({ label: 'Baixando a versão 1.2.0…', enabled: false });
  await emitir('update-downloaded', '1.2.0');
  await expect.poll(estado).toEqual({ tipo: 'reiniciar', versao: '1.2.0', rotulo: 'Reiniciar para atualizar (1.2.0)' });
  expect(await primeiroItem()).toEqual({ label: 'Reiniciar para atualizar (1.2.0)', enabled: true });

  await executar();
  expect(await s.app.evaluate(() => (globalThis as unknown as { __ingles: { atualizacao: { falso: { instalacoes: unknown[] } } } }).__ingles.atualizacao.falso.instalacoes)).toEqual([{ silencioso: false, reabrir: true }]);
  expect(await s.app.evaluate(() => (globalThis as unknown as G).__ingles.conta.urlsAbertas)).toEqual([]);
});

test('o chat recebe o aviso na hora, sem recarregar', async () => {
  s = await abrirApp({ INGLES_ATUALIZAR_MODO: 'so-avisar' });
  const recebidos = await s.chat.evaluate(() => {
    const api = (globalThis as unknown as { ingles: { atualizacao: { aoMudar(f: (e: unknown) => void): () => void } } }).ingles;
    (globalThis as unknown as { __recebidos: unknown[] }).__recebidos = [];
    api.atualizacao.aoMudar((e) => (globalThis as unknown as { __recebidos: unknown[] }).__recebidos.push(e));
    return 0;
  });
  expect(recebidos).toBe(0);
  await emitir('update-available', '1.3.0');
  await expect.poll(() => s.chat.evaluate(() => (globalThis as unknown as { __recebidos: unknown[] }).__recebidos.length)).toBe(1);
});
