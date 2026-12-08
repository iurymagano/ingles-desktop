import { expect, test } from '@playwright/test';
import { type Sessao, abrirApp, lerJsonDe, paginaDe } from './app';
import { print } from './prints';

let s: Sessao;
test.beforeEach(async () => {
  s = await abrirApp();
});
test.afterEach(async () => {
  await s.encerrar();
});

async function pergunta(texto: string): Promise<void> {
  const caixa = s.chat.getByLabel('Frase para traduzir e explicar');
  await caixa.fill(texto);
  await caixa.press('Enter');
  await expect(s.chat.locator('.ex')).toHaveCount(2);
}

/** Conta quantas vezes o navegador mandou tocar um áudio (cada audição do loop é um play). */
interface Contador {
  __plays: number;
  HTMLMediaElement: { prototype: { play(): Promise<void> } };
}
async function contarPlays(): Promise<void> {
  await s.chat.evaluate(() => {
    const w = globalThis as unknown as Contador;
    w.__plays = 0;
    const proto = w.HTMLMediaElement.prototype;
    const original = proto.play;
    proto.play = function (this: unknown) {
      w.__plays++;
      return original.call(this);
    };
  });
}
const plays = () => s.chat.evaluate(() => (globalThis as unknown as Contador).__plays);

test.describe('velocidade da fala', () => {
  test('quem nunca mexeu começa em 0,85x, com o botão no chat acima da caixa de texto', async () => {
    const botao = s.chat.getByRole('button', { name: 'Velocidade da fala' });
    await expect(botao).toHaveText('0,85x');
    const b = await botao.boundingBox();
    const caixa = await s.chat.getByLabel('Frase para traduzir e explicar').boundingBox();
    expect((b?.y ?? 0) + (b?.height ?? 0)).toBeLessThanOrEqual(caixa?.y ?? 0);
  });

  test('o popover tem os quatro atalhos e o ajuste fino; escolher grava e vale nas Preferências', async () => {
    await s.chat.getByRole('button', { name: 'Velocidade da fala' }).click();
    const pop = s.chat.getByRole('dialog', { name: 'Velocidade da fala' });
    await expect(pop.getByRole('menuitemradio')).toHaveText(['Bem devagar0,6x', 'Devagar0,75x', 'Normal0,9x', 'Natural1,0x']);
    // O padrão 0,85x não é nenhum dos atalhos: nenhum fica marcado.
    await expect(pop.locator('.vel-preset.on')).toHaveCount(0);
    await expect(pop.locator('.vel-escala')).toContainText('0,5x');
    await expect(pop.locator('.vel-escala')).toContainText('0,85x');
    await expect(pop.locator('.vel-escala')).toContainText('1,25x');
    await print(s.chat, 'velocidade-chat');

    await pop.getByRole('menuitemradio', { name: /Devagar/ }).click();
    await expect(s.chat.getByRole('button', { name: 'Velocidade da fala' })).toHaveText('0,75x');
    await expect(pop.locator('.vel-preset.on')).toHaveText('Devagar0,75x');
    await expect.poll(() => (lerJsonDe(s.dados, 'preferencias.json') as { velocidade: number }).velocidade).toBe(0.75);

    // Esc fecha só o popover; a janela do chat continua aberta.
    await s.chat.keyboard.press('Escape');
    await expect(pop).toHaveCount(0);
    await expect(s.chat.locator('.janela')).toBeVisible();

    s.app.evaluate(() => (globalThis as unknown as { __ingles: { janelas: { abrirPreferencias(): void } } }).__ingles.janelas.abrirPreferencias());
    const prefs = await paginaDe(s.app, '/prefs/');
    await expect(prefs.locator('#velocidade')).toHaveValue('0.75');
    await expect(prefs.locator('output[for="velocidade"]')).toHaveText('0,75x');
    // E o caminho contrário: mexer nas Preferências muda o botão do chat.
    await prefs.locator('#velocidade').fill('1.1');
    await expect(s.chat.getByRole('button', { name: 'Velocidade da fala' })).toHaveText('1,1x');
  });

  test('clicar fora fecha o popover e o ajuste fino respeita 0,5x a 1,25x', async () => {
    await s.chat.getByRole('button', { name: 'Velocidade da fala' }).click();
    const faixa = s.chat.getByRole('slider', { name: /ajuste fino/ });
    await expect(faixa).toHaveAttribute('min', '0.5');
    await expect(faixa).toHaveAttribute('max', '1.25');
    await faixa.fill('1.25');
    await expect(s.chat.getByRole('button', { name: 'Velocidade da fala' })).toHaveText('1,25x');
    await s.chat.locator('.cab').click({ position: { x: 5, y: 5 } });
    await expect(s.chat.getByRole('dialog', { name: 'Velocidade da fala' })).toHaveCount(0);
  });

  test('em Palavras o botão fica ao lado de "Ouvir todas", com a pausa de 0 a 3 s', async () => {
    await s.chat.getByRole('tab', { name: 'Palavras' }).click();
    const grupo = s.chat.locator('#aba-palavras .bar .grp');
    const botao = grupo.getByRole('button', { name: 'Velocidade da fala' });
    await expect(botao).toHaveText('0,85x');
    await expect(grupo.getByRole('button', { name: /Ouvir todas/ })).toBeVisible();
    await botao.click();
    const pop = s.chat.getByRole('dialog', { name: 'Velocidade da fala' });
    const pausa = pop.getByRole('slider', { name: /Pausa/ });
    await expect(pausa).toHaveAttribute('min', '0');
    await expect(pausa).toHaveAttribute('max', '3');
    await expect(pop).toContainText('0,25 s');
    await pausa.fill('2');
    await expect(pop).toContainText('2 s');
    await expect.poll(() => (lerJsonDe(s.dados, 'preferencias.json') as { pausaTodas: number }).pausaTodas).toBe(2);
    await print(s.chat, 'velocidade-palavras');
  });
});

test.describe('repetir em loop', () => {
  test('toca 3 vezes com pausa, mostra 1/3, 2/3, 3/3 e termina sozinho', async () => {
    await pergunta('Nice to meet you');
    await contarPlays();
    const exemplo = s.chat.locator('.ex').first();
    await exemplo.locator('button.rp').click();

    const faixa = exemplo.locator('.loop');
    await expect(faixa).toBeVisible();
    await expect(exemplo).toHaveClass(/live/);
    await expect(faixa.locator('.traco')).toHaveCount(3);
    await expect(faixa.locator('.cnt')).toHaveText('1/3');
    await expect(faixa.locator('.st')).toHaveText('pausa: repita em voz alta');
    await expect(faixa.locator('.cnt')).toHaveText('2/3');
    await print(s.chat, 'repetir-2de3');
    await expect(faixa.locator('.traco.feito')).toHaveCount(1);
    await expect(faixa.locator('.traco.atual')).toHaveCount(1);
    await expect(faixa.locator('.cnt')).toHaveText('3/3');
    await expect(faixa).toHaveCount(0, { timeout: 10_000 });
    await expect(exemplo).not.toHaveClass(/live/);
    expect(await plays()).toBe(3);
  });

  test('"Parar" encerra na hora e não toca mais', async () => {
    await pergunta('Nice to meet you');
    await contarPlays();
    const exemplo = s.chat.locator('.ex').first();
    await exemplo.locator('button.rp').click();
    await expect(exemplo.locator('.cnt')).toHaveText('2/3');
    await exemplo.getByRole('button', { name: 'Parar' }).click();
    await expect(exemplo.locator('.loop')).toHaveCount(0);
    await expect(exemplo.locator('button.rp')).not.toHaveClass(/on/);
    const antes = await plays();
    await s.chat.waitForTimeout(2200);
    expect(await plays()).toBe(antes);
    expect(antes).toBeLessThan(3);
  });

  test('segurar o botão abre 3, 5 ou 10 vezes', async () => {
    await pergunta('Nice to meet you');
    const exemplo = s.chat.locator('.ex').first();
    const botao = exemplo.locator('button.rp');
    const caixa = await botao.boundingBox();
    await s.chat.mouse.move((caixa?.x ?? 0) + 10, (caixa?.y ?? 0) + 10);
    await s.chat.mouse.down();
    await s.chat.waitForTimeout(700);
    await s.chat.mouse.up();
    const menu = s.chat.getByRole('menu', { name: 'Quantas vezes repetir' });
    await expect(menu.getByRole('menuitemradio')).toHaveText(['3 vezes', '5 vezes', '10 vezes']);
    await print(s.chat, 'repetir-menu');
    await menu.getByRole('menuitemradio', { name: '5 vezes' }).click();
    await expect(exemplo.locator('.loop .traco')).toHaveCount(5);
    await expect(botao).toHaveAttribute('aria-label', /Repetir 5 vezes/);
    await exemplo.getByRole('button', { name: 'Parar' }).click();
    await expect(exemplo.locator('.loop')).toHaveCount(0);
  });

  test('tocar outro áudio durante a pausa encerra o loop sem cortar o novo som', async () => {
    await pergunta('Nice to meet you');
    const exemplos = s.chat.locator('.ex');
    await exemplos.first().locator('button.rp').click();
    await expect(exemplos.first().locator('.st')).toHaveText('pausa: repita em voz alta');
    await exemplos.nth(1).locator('button.au').click();
    await expect(exemplos.first().locator('.loop')).toHaveCount(0);
  });

  test('a frase inteira também tem o botão de repetir, ao lado do áudio', async () => {
    await pergunta('Nice to meet you');
    const frase = s.chat.locator('.phrase');
    await expect(frase.locator('button.rp')).toBeVisible();
    await expect(frase.locator('button.au')).toBeVisible();
    await frase.locator('button.rp').click();
    await expect(frase.locator('.loop')).toBeVisible();
    await frase.getByRole('button', { name: 'Parar' }).click();
    await expect(frase.locator('.loop')).toHaveCount(0);
  });
});
