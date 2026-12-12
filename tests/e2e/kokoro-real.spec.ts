import { expect, test } from '@playwright/test';
import { abrirApp } from './app';

/**
 * Opcional: gera áudio de verdade com o Kokoro (roda no computador, sem Claude nem Fish).
 * Só roda se INGLES_MODELOS apontar para uma pasta com o modelo já baixado, por exemplo:
 *   INGLES_MODELOS=$HOME/.cache/ingles-modelos npx playwright test tests/e2e/kokoro-real.spec.ts
 */
const pastaModelos = process.env.INGLES_MODELOS;

test.skip(!pastaModelos, 'Defina INGLES_MODELOS com a pasta do modelo Kokoro para rodar este teste.');

test('o Kokoro de verdade carrega e gera um áudio WAV em inglês', async () => {
  test.setTimeout(120_000);
  const s = await abrirApp({ INGLES_VOZ: '', INGLES_MODELOS: pastaModelos ?? '' });
  try {
    // Enquanto o modelo carrega, a fala cai para a voz do sistema; depois vem o Kokoro.
    await expect
      .poll(
        () =>
          s.app.evaluate(async () => {
            const g = globalThis as unknown as {
              __ingles: { voz: { falar(t: string): Promise<{ tipo: string; motor?: string; dados?: Uint8Array }> } };
            };
            const r = await g.__ingles.voz.falar('Nice to meet you.');
            return { tipo: r.tipo, motor: r.motor ?? null, bytes: r.dados?.length ?? 0 };
          }),
        { timeout: 100_000, intervals: [1_000] },
      )
      .toMatchObject({ tipo: 'audio', motor: 'kokoro' });

    const r = await s.app.evaluate(async () => {
      const g = globalThis as unknown as { __ingles: { voz: { falar(t: string): Promise<{ dados?: Uint8Array; mime?: string }> } } };
      const a = await g.__ingles.voz.falar('Nice to meet you.');
      const d = a.dados ?? new Uint8Array();
      return { mime: a.mime, bytes: d.length, riff: String.fromCharCode(...d.slice(0, 4)) };
    });
    expect(r.mime).toBe('audio/wav');
    expect(r.riff).toBe('RIFF');
    expect(r.bytes).toBeGreaterThan(20_000);
  } finally {
    await s.encerrar();
  }
});
