import { expect, test } from '@playwright/test';
import { type Sessao, abrirApp } from './app';
import { print } from './prints';

// Treino de pronúncia: o microfone é o falso do Chromium (use-fake-device-for-media-stream) e o
// reconhecimento é o falso do app (INGLES_FALA=falsa); a captura, a reamostragem, o IPC e a tela
// são os de verdade.

const ENTRADA = "If someone says 'I am great!', how do you respond?";
const EXEMPLO = 'Glad to hear it! What happened?';

let s: Sessao;
test.beforeEach(async () => {
  s = await abrirApp({ INGLES_FALA: 'falsa' });
  const caixa = s.chat.getByLabel('Frase para traduzir e explicar');
  await caixa.fill(ENTRADA);
  await caixa.press('Enter');
  await expect(s.chat.locator('.ex')).toHaveCount(2);
});
test.afterEach(async () => {
  await s.encerrar();
});

const painel = () => s.chat.getByRole('dialog', { name: 'Treino de pronúncia' });
const microfoneDoExemplo = () => s.chat.locator('.ex').first().locator('button.mc');

interface GanchoFala {
  __ingles: { fala: { definirTextoFalso(t: string): void; reconhecer(a: Float32Array): Promise<unknown> } };
  __ultima?: { n: number; pico: number };
}

/** O que o "reconhecimento" vai devolver, e guarda o tamanho e o pico do áudio que chegou ao main. */
async function prepararFala(texto: string): Promise<void> {
  await s.app.evaluate((_e, t) => {
    const g = globalThis as unknown as GanchoFala;
    const fala = g.__ingles.fala;
    fala.definirTextoFalso(t);
    const original = fala.reconhecer.bind(fala);
    fala.reconhecer = async (a: Float32Array) => {
      let pico = 0;
      for (const v of a) pico = Math.max(pico, Math.abs(v));
      g.__ultima = { n: a.length, pico };
      return original(a);
    };
  }, texto);
}
const ultimaGravacao = () => s.app.evaluate(() => (globalThis as unknown as GanchoFala).__ultima);

async function gravarAte(segundos: number): Promise<void> {
  await microfoneDoExemplo().click();
  await expect(painel()).toBeVisible();
  await expect(painel().getByRole('button', { name: 'Parar e ver o resultado' })).toBeVisible();
  await expect(painel().locator('.ms-tempo')).toHaveText(`0:0${segundos}`, { timeout: 8000 });
}

test.describe('microfone: treino de pronúncia', () => {
  test('o botão do microfone fica ao lado do áudio na frase, nos trechos e nos exemplos', async () => {
    await expect(s.chat.locator('.phrase button.mc')).toHaveCount(1);
    await expect(s.chat.locator('.part button.mc')).toHaveCount(4);
    await expect(s.chat.locator('.ex button.mc')).toHaveCount(2);
    const mic = await microfoneDoExemplo().boundingBox();
    const au = await s.chat.locator('.ex').first().locator('button.au').boundingBox();
    expect(mic && au && mic.x < au.x).toBe(true);
    expect(mic?.width).toBe(26);
    await expect(microfoneDoExemplo()).toHaveAttribute('aria-label', `Treinar a pronúncia: ${EXEMPLO}`);
  });

  test('grava com o microfone falso e mostra a nota, as palavras erradas e as dicas', async () => {
    await prepararFala('glad to ear it what happen');
    await gravarAte(2);
    await expect(painel().locator('.ms-frase')).toHaveText(EXEMPLO);
    await expect(painel().getByText('Gravando', { exact: true })).toBeVisible();
    // A onda mexe com o som que chega (o microfone falso do Chromium faz um bipe por segundo).
    await expect
      .poll(() => painel().locator('.ms-b').evaluateAll((els) => Math.max(...els.map((e) => Number.parseFloat((e as unknown as { style: { height: string } }).style.height)))))
      .toBeGreaterThan(8);
    await expect(microfoneDoExemplo()).toHaveClass(/on/);
    await print(s.chat, 'microfone-gravando');

    await painel().getByRole('button', { name: 'Parar e ver o resultado' }).click();
    await expect(painel().locator('.ms-nota b')).toHaveText('4 de 6');
    await expect(painel().locator('.ms-nota span')).toHaveText('palavras bem pronunciadas');
    await expect(painel().locator('.ms-chip.certa')).toHaveCount(4);
    await expect(painel().locator('.ms-chip.errada')).toHaveText([/hear/, /happened/]);
    await expect(painel().locator('.ms-ouvi')).toHaveText(['ouvi: ear', 'ouvi: happen']);
    await expect(painel().locator('.ms-dica')).toHaveCount(2);
    await expect(painel().locator('.ms-dica b')).toHaveText(['hear: ', 'happened: ']);
    await expect(painel().getByRole('button', { name: 'Ouvir de novo' })).toBeVisible();
    await expect(painel().getByRole('button', { name: 'Tentar de novo' })).toBeFocused();
    await print(s.chat, 'microfone-resultado');

    // O áudio que foi ao reconhecimento é a gravação de verdade: 16 kHz, com som e dentro do limite.
    const g = await ultimaGravacao();
    expect(g?.n).toBeGreaterThan(16_000 * 1.5);
    expect(g?.n).toBeLessThan(16_000 * 10.5);
    expect(g?.pico).toBeGreaterThan(0.01);
  });

  test('tudo certo: nota cheia e nenhuma dica', async () => {
    await prepararFala('glad to hear it what happened');
    await gravarAte(1);
    await painel().getByRole('button', { name: 'Parar e ver o resultado' }).click();
    await expect(painel().locator('.ms-nota b')).toHaveText('6 de 6');
    await expect(painel().locator('.ms-nota span')).toContainText('Tudo certo');
    await expect(painel().locator('.ms-chip.errada')).toHaveCount(0);
    await expect(painel().locator('.ms-dica')).toHaveCount(0);
  });

  test('Tentar de novo volta a gravar; Esc e o véu fecham só o painel e o foco volta ao botão', async () => {
    await prepararFala('glad to hear it what happened');
    await gravarAte(1);
    await painel().getByRole('button', { name: 'Parar e ver o resultado' }).click();
    await painel().getByRole('button', { name: 'Tentar de novo' }).click();
    await expect(painel().getByRole('button', { name: 'Parar e ver o resultado' })).toBeVisible();
    await expect(painel().locator('.ms-tempo')).toHaveText('0:00');

    await s.chat.keyboard.press('Escape');
    await expect(painel()).toHaveCount(0);
    await expect(s.chat.locator('.janela')).toBeVisible();
    await expect(microfoneDoExemplo()).toBeFocused();
    await expect(microfoneDoExemplo()).not.toHaveClass(/on/);

    // Clicar fora do painel (no véu) também fecha e descarta a gravação.
    await microfoneDoExemplo().click();
    await expect(painel()).toBeVisible();
    await s.chat.locator('.ms-veu').click({ position: { x: 20, y: 20 } });
    await expect(painel()).toHaveCount(0);
  });

  test('"Ouvir de novo" toca a frase-alvo', async () => {
    await prepararFala('glad to hear it what happened');
    await s.chat.evaluate(() => {
      const w = globalThis as unknown as { __plays: number; HTMLMediaElement: { prototype: { play(): Promise<void> } } };
      w.__plays = 0;
      const original = w.HTMLMediaElement.prototype.play;
      w.HTMLMediaElement.prototype.play = function (this: unknown) {
        w.__plays++;
        return original.call(this);
      };
    });
    await gravarAte(1);
    await painel().getByRole('button', { name: 'Parar e ver o resultado' }).click();
    await painel().getByRole('button', { name: 'Ouvir de novo' }).click();
    await expect.poll(() => s.chat.evaluate(() => (globalThis as unknown as { __plays: number }).__plays)).toBe(1);
  });

  test('microfone bloqueado e microfone ausente têm aviso próprio e deixam tentar de novo', async () => {
    for (const [erro, titulo, trecho] of [
      ['NotAllowedError', 'Microfone bloqueado', 'Libere em'],
      ['NotFoundError', 'Sem microfone', 'Conecte um'],
    ] as const) {
      await s.chat.evaluate((nome) => {
        const w = globalThis as unknown as {
          DOMException: new (m: string, n: string) => unknown;
          navigator: { mediaDevices: { getUserMedia: () => Promise<never> } };
        };
        w.navigator.mediaDevices.getUserMedia = () => Promise.reject(new w.DOMException('teste', nome));
      }, erro);
      await microfoneDoExemplo().click();
      await expect(painel().getByRole('alert')).toContainText(titulo);
      await expect(painel().getByRole('alert')).toContainText(trecho);
      await expect(painel().getByRole('button', { name: 'Tentar de novo' })).toBeVisible();
      if (erro === 'NotAllowedError') {
        await s.chat.waitForTimeout(400); // deixa o painel terminar de subir antes da captura
        await print(s.chat, 'microfone-bloqueado');
      }
      await painel().getByRole('button', { name: 'Fechar', exact: true }).first().click();
      await expect(painel()).toHaveCount(0);
    }
  });

  test('a gravação para sozinha em 10 segundos e já mostra o resultado', async () => {
    await prepararFala('glad to hear it what happened');
    await microfoneDoExemplo().click();
    await expect(painel().getByRole('button', { name: 'Parar e ver o resultado' })).toBeVisible();
    await expect(painel().locator('.ms-nota b')).toHaveText('6 de 6', { timeout: 20_000 });
    const g = await ultimaGravacao();
    expect(g?.n).toBeGreaterThan(16_000 * 9.5);
    expect(g?.n).toBeLessThanOrEqual(16_000 * 10 + 100);
  });
});
