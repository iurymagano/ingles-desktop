import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TAXA_FALA, reamostrar } from '../../src/shared/audio-pcm';
import { compararFala, notaDe } from '../../src/shared/pronuncia';
import { decodificarWavPcm16 } from '../../src/main/fala/wav-leitura';
import { criarMotorWhisper } from '../../src/main/fala/whisper';
import { criarMotorKokoro } from '../../src/main/voz/kokoro';

/**
 * Teste REAL e opcional: o Kokoro do app fala uma frase, o WAV vai para o Whisper local e o
 * resultado passa pela comparação. Baixa o modelo do Whisper (~80 MB) na primeira vez.
 *
 *   INGLES_TESTE_REAL=1 INGLES_MODELOS=<pasta com o Kokoro> npx vitest run tests/unit/whisper-real.test.ts
 *
 * INGLES_MODELOS_FALA aponta para a pasta do Whisper (padrão: uma pasta temporária nova, para medir o
 * download). INGLES_RELATORIO_REAL=<arquivo.json> grava os números.
 */
const ativo = process.env.INGLES_TESTE_REAL === '1' && !!process.env.INGLES_MODELOS;
const FRASE = "I've been working here for two years";

describe.skipIf(!ativo)('Whisper real, com áudio do Kokoro', () => {
  it('reconhece a frase falada e dá nota na comparação', { timeout: 600_000 }, async () => {
    const dirKokoro = process.env.INGLES_MODELOS as string;
    const dirWhisper = process.env.INGLES_MODELOS_FALA ?? mkdtempSync(join(tmpdir(), 'ingles-whisper-'));
    const relatorio: Record<string, unknown> = { frase: FRASE };
    const log = (l: string) => console.error(l);

    // 1) O áudio vem do Kokoro do próprio app.
    const kokoro = criarMotorKokoro({ dirModelos: dirKokoro, aoStatus: () => undefined, log });
    await kokoro.preparar();
    expect(kokoro.estado()).toBe('pronto');
    const falar = async (texto: string, velocidade = 0.85) => {
      const wav = await kokoro.sintetizar(texto, 'af_heart', velocidade);
      const { audio, taxa } = decodificarWavPcm16(wav);
      return reamostrar(audio, taxa, TAXA_FALA);
    };
    const certa = await falar(FRASE);
    relatorio.duracaoAudioS = Number((certa.length / TAXA_FALA).toFixed(2));

    // 2) Download e carga do Whisper.
    const progresso: number[] = [];
    const t0 = Date.now();
    const whisper = criarMotorWhisper({
      dirModelos: dirWhisper,
      aoStatus: (s) => {
        if (s.estado === 'baixando' && s.pct !== undefined) progresso.push(s.pct);
      },
      log,
    });
    await whisper.preparar();
    expect(whisper.estado()).toBe('pronto');
    relatorio.carregarWhisperMs = Date.now() - t0;
    relatorio.pctsDoDownload = progresso.length;
    relatorio.pctMaximo = Math.max(0, ...progresso);

    // 3) Reconhecer: frase certa, e uma com duas palavras trocadas (o aluno "errou").
    const t1 = Date.now();
    const ouvidoCerto = await whisper.reconhecer(certa);
    relatorio.reconhecerMs = Date.now() - t1;
    relatorio.ouvido = ouvidoCerto;
    const comp = compararFala(FRASE, ouvidoCerto);
    relatorio.nota = notaDe(comp);

    const t2 = Date.now();
    const errada = await falar("I've been walking here for two ears");
    const ouvidoErrado = await whisper.reconhecer(errada);
    relatorio.reconhecerErradoMs = Date.now() - t2;
    relatorio.ouvidoErrado = ouvidoErrado;
    const compErrada = compararFala(FRASE, ouvidoErrado);
    relatorio.notaErrada = notaDe(compErrada);
    relatorio.palavrasDiferentes = compErrada.palavras.filter((p) => p.estado !== 'certa').map((p) => `${p.texto} -> ${p.ouvido ?? '(faltou)'}`);

    console.error(`[whisper-real] ${JSON.stringify(relatorio)}`);
    if (process.env.INGLES_RELATORIO_REAL) writeFileSync(process.env.INGLES_RELATORIO_REAL, JSON.stringify(relatorio, null, 2));
    if (!process.env.INGLES_MODELOS_FALA) rmSync(dirWhisper, { recursive: true, force: true });

    expect(comp.certas).toBeGreaterThanOrEqual(6);
    expect(compErrada.certas).toBeLessThan(comp.certas);
  });
});
