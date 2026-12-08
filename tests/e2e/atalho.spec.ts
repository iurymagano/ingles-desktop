import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import type { AtalhoGlobal, RegistroDeTeste } from '../../src/main/atalho-global';
import type { Bandeja } from '../../src/main/bandeja';
import type { ConfigMain } from '../../src/main/config';
import type { Janelas } from '../../src/main/janelas';
import { atalhoPadrao, rotuloDoAtalho } from '../../src/shared/atalho';
import { type Sessao, abrirApp, paginaDe } from './app';
import { print } from './prints';

interface GanchosAtalho {
  janelas: Janelas;
  bandeja: Bandeja;
  config: ConfigMain;
  atalho: { controle: AtalhoGlobal; registro: RegistroDeTeste };
}
/** As funções passadas a `evaluate` rodam no main e não enxergam nada deste arquivo: o gancho é lido dentro delas. */
type G = { __ingles: GanchosAtalho };

const PADRAO = atalhoPadrao(process.platform);
const ROTULO_PADRAO = rotuloDoAtalho(PADRAO, process.platform);

let s: Sessao;
test.beforeEach(async () => {
  s = await abrirApp();
});
test.afterEach(async () => {
  await s.encerrar();
});

const registrados = () => s.app.evaluate(() => (globalThis as unknown as G).__ingles.atalho.registro.registrados());
const copiar = (texto: string) => s.app.evaluate(({ clipboard }, t) => clipboard.writeText(t), texto);
const apertar = (combinacao: string) => s.app.evaluate((_e, c) => (globalThis as unknown as G).__ingles.atalho.registro.disparar(c), combinacao);
const chatVisivel = () => s.app.evaluate(() => (globalThis as unknown as G).__ingles.janelas.janelaChat?.isVisible() ?? false);
const esconderChat = () => s.app.evaluate(() => (globalThis as unknown as G).__ingles.janelas.fecharChat());

async function abrirPrefs() {
  await s.app.evaluate(() => (globalThis as unknown as G).__ingles.janelas.abrirPreferencias());
  return paginaDe(s.app, '/prefs/');
}

test('registra o atalho padrão da plataforma e mostra no menu da bandeja', async () => {
  expect(await registrados()).toEqual([PADRAO]);
  const itens = await s.app.evaluate(() => (globalThis as unknown as G).__ingles.bandeja.itensVisiveis());
  expect(itens.find((i) => i.label === 'Abrir chat')?.accelerator).toBe(PADRAO);
  expect(await s.app.evaluate(() => (globalThis as unknown as G).__ingles.config.publica().atalhoEstado)).toBe('ativo');
});

test('com o chip em "Corrigir texto": o atalho continua explicando (volta o modo para "Explicar")', async () => {
  await s.chat.getByRole('radio', { name: 'Corrigir texto' }).click();
  await copiar('nice to meet you');
  expect(await apertar(PADRAO)).toBe(true);
  await expect(s.chat.locator('.me')).toHaveText('nice to meet you');
  await expect(s.chat.locator('.phrase b')).toHaveText('Nice to meet you.');
  await expect(s.chat.locator('.cartao-texto')).toHaveCount(0);
  await expect(s.chat.getByRole('radio', { name: 'Explicar' })).toHaveAttribute('aria-checked', 'true');
});

test('com texto copiado: abre o chat e explica o texto como se tivesse sido digitado', async () => {
  await esconderChat();
  expect(await chatVisivel()).toBe(false);
  await copiar('  nice   to meet you\n');
  expect(await apertar(PADRAO)).toBe(true);

  await expect.poll(chatVisivel).toBe(true);
  await expect(s.chat.locator('.me')).toHaveText('nice to meet you');
  await expect(s.chat.locator('.phrase b')).toHaveText('Nice to meet you.');
  await expect(s.chat.getByRole('heading', { name: /Escreva uma frase/ })).toBeHidden();
  await print(s.chat, 'atalho-chat-explicando');
});

test('com a bolinha ligada: o atalho traz o chat de volta e explica', async () => {
  await s.chat.getByRole('button', { name: 'Minimizar para a bolinha' }).click();
  await expect.poll(chatVisivel).toBe(false);
  await copiar('nice to meet you');
  await apertar(PADRAO);
  await expect.poll(chatVisivel).toBe(true);
  await expect(s.chat.locator('.me')).toHaveText('nice to meet you');
});

test('sem texto copiado: só abre o chat, sem perguntar nada', async () => {
  await esconderChat();
  await copiar('');
  await apertar(PADRAO);
  await expect.poll(chatVisivel).toBe(true);
  await expect(s.chat.locator('.me')).toHaveCount(0);
  await expect(s.chat.getByRole('heading', { name: /Escreva uma frase/ })).toBeVisible();
});

test('chat que precisa ser criado de novo busca o texto pendente ao terminar de montar', async () => {
  await s.app.evaluate(() => (globalThis as unknown as G).__ingles.janelas.janelaChat?.destroy());
  expect(await s.app.evaluate(() => (globalThis as unknown as G).__ingles.janelas.janelaChat === null)).toBe(true);
  await copiar('nice to meet you');
  await apertar(PADRAO);

  const novo = await paginaDe(s.app, '/chat/');
  await expect(novo.locator('.me')).toHaveText('nice to meet you');
  await expect(novo.locator('.phrase b')).toHaveText('Nice to meet you.');
  // O texto foi entregue uma vez só: apertar de novo sem copiar nada outra coisa não repete a pergunta.
  await copiar('');
  await apertar(PADRAO);
  await expect(novo.locator('.me')).toHaveCount(1);
});

test('texto copiado enorme vai cortado no limite da caixa do chat', async () => {
  await esconderChat();
  await copiar('palavra '.repeat(400));
  await apertar(PADRAO);
  await expect(s.chat.locator('.me')).toBeVisible();
  const enviado = (await s.chat.locator('.me').innerText()).length;
  expect(enviado).toBeLessThanOrEqual(500);
  expect(enviado).toBeGreaterThan(400);
});

test.describe('nas Preferências', () => {
  test('o campo mostra o atalho de agora; trocar registra a nova combinação e guarda', async () => {
    const prefs = await abrirPrefs();
    const campo = prefs.getByLabel('Abrir o chat e explicar o texto copiado');
    await expect(campo).toHaveValue(ROTULO_PADRAO);
    await expect(prefs.locator('#atalho-msg')).toContainText(`Ativo: ${ROTULO_PADRAO}`);
    await expect(prefs.getByRole('button', { name: 'Restaurar padrão' })).toBeHidden();
    await campo.scrollIntoViewIfNeeded();
    await print(prefs, 'atalho-prefs');

    await campo.fill('ctrl + shift + k');
    await campo.press('Enter');
    const novoRotulo = rotuloDoAtalho('Control+Shift+K', process.platform);
    await expect(prefs.locator('#atalho-msg')).toContainText(`Ativo: ${novoRotulo}`);
    await expect(campo).toHaveValue(novoRotulo);
    expect(await registrados()).toEqual(['Control+Shift+K']);
    const itens = await s.app.evaluate(() => (globalThis as unknown as G).__ingles.bandeja.itensVisiveis());
    expect(itens.find((i) => i.label === 'Abrir chat')?.accelerator).toBe('Control+Shift+K');
    expect(JSON.parse(readFileSync(join(s.dados, 'preferencias.json'), 'utf8'))).toMatchObject({ atalho: 'Control+Shift+K' });

    // O atalho antigo não responde mais; o novo sim.
    await esconderChat();
    await copiar('nice to meet you');
    expect(await apertar(PADRAO)).toBe(false);
    expect(await chatVisivel()).toBe(false);
    expect(await apertar('Control+Shift+K')).toBe(true);
    await expect.poll(chatVisivel).toBe(true);

    // "Restaurar padrão" volta à combinação original.
    await prefs.getByRole('button', { name: 'Restaurar padrão' }).click();
    await expect(campo).toHaveValue(ROTULO_PADRAO);
    expect(await registrados()).toEqual([PADRAO]);
  });

  test('o atalho escolhido é lembrado quando o app abre de novo', async () => {
    const prefs = await abrirPrefs();
    await prefs.getByLabel('Abrir o chat e explicar o texto copiado').fill('Ctrl+Alt+J');
    await prefs.getByLabel('Abrir o chat e explicar o texto copiado').press('Enter');
    await expect(prefs.locator('#atalho-msg')).toContainText('Ativo');

    await s.app.close();
    const outro = await abrirApp({ INGLES_USERDATA: s.dados });
    try {
      expect(await outro.app.evaluate(() => (globalThis as unknown as G).__ingles.atalho.registro.registrados())).toEqual(['Control+Alt+J']);
    } finally {
      await outro.encerrar();
    }
  });

  test('apertar as teclas no campo grava a combinação na hora', async () => {
    const prefs = await abrirPrefs();
    const campo = prefs.getByLabel('Abrir o chat e explicar o texto copiado');
    await campo.focus();
    await campo.press('Control+Alt+KeyJ');
    await expect(prefs.locator('#atalho-msg')).toContainText('Ativo');
    expect(await registrados()).toEqual(['Control+Alt+J']);
    await expect(campo).toHaveValue(rotuloDoAtalho('Control+Alt+J', process.platform));
  });

  test('combinação inválida: explica o motivo e o atalho que vale continua o mesmo', async () => {
    const prefs = await abrirPrefs();
    const campo = prefs.getByLabel('Abrir o chat e explicar o texto copiado');
    const msg = prefs.locator('#atalho-msg');

    await campo.fill('Ctrl+C');
    await campo.press('Enter');
    await expect(msg).toContainText('pelo menos dois modificadores');
    await expect(msg).toHaveClass(/erro/);
    await expect(campo).toHaveValue(ROTULO_PADRAO);

    await campo.fill('Ctrl+Alt+Banana');
    await campo.press('Enter');
    await expect(msg).toContainText('"Banana"');

    await campo.fill('');
    await campo.press('Enter');
    await expect(msg).toContainText('Digite uma combinação');

    expect(await registrados()).toEqual([PADRAO]);
    // Nada foi gravado: sem troca válida não há arquivo de preferências.
    expect(existsSync(join(s.dados, 'preferencias.json'))).toBe(false);
  });

  test('outro app já usa a combinação: avisa, não troca e não guarda', async () => {
    await s.app.evaluate(() => (globalThis as unknown as G).__ingles.atalho.registro.ocupar('Control+Alt+J'));
    const prefs = await abrirPrefs();
    const campo = prefs.getByLabel('Abrir o chat e explicar o texto copiado');
    await campo.fill('Ctrl+Alt+J');
    await campo.press('Enter');

    const msg = prefs.locator('#atalho-msg');
    await expect(msg).toContainText(`Outro app já usa ${rotuloDoAtalho('Control+Alt+J', process.platform)}`);
    await expect(msg).toHaveClass(/erro/);
    await expect(campo).toHaveValue(ROTULO_PADRAO);
    expect(await registrados()).toEqual([PADRAO]);
    expect(await s.app.evaluate(() => (globalThis as unknown as G).__ingles.config.publica().atalho)).toBe(PADRAO);
  });
});

test('combinação já ocupada por outro app ao abrir: as Preferências avisam, o app segue funcionando', async () => {
  await s.encerrar();
  s = await abrirApp({ INGLES_ATALHO_OCUPADO: PADRAO });
  expect(await registrados()).toEqual([]);
  expect(await s.app.evaluate(() => (globalThis as unknown as G).__ingles.config.publica().atalhoEstado)).toBe('em-uso');

  const prefs = await abrirPrefs();
  const msg = prefs.locator('#atalho-msg');
  await expect(msg).toContainText(`Outro app já usa ${ROTULO_PADRAO}`);
  await expect(msg).toHaveClass(/erro/);
  await prefs.locator('#atalho').scrollIntoViewIfNeeded();
  await print(prefs, 'atalho-prefs-em-uso');

  // Escolher outra combinação livre resolve na hora.
  const campo = prefs.getByLabel('Abrir o chat e explicar o texto copiado');
  await campo.fill('Ctrl+Alt+J');
  await campo.press('Enter');
  await expect(msg).toContainText('Ativo');
  await expect(msg).not.toHaveClass(/erro/);
  expect(await registrados()).toEqual(['Control+Alt+J']);
});
