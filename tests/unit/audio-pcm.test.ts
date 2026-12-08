import { describe, expect, it } from 'vitest';
import { duracaoS, juntarPedacos, nivelRms, reamostrar, textoTempo } from '../../src/shared/audio-pcm';
import { decodificarWavPcm16 } from '../../src/main/fala/wav-leitura';
import { codificarWavPcm16 } from '../../src/main/voz/wav';

function seno(taxa: number, hz: number, segundos: number): Float32Array {
  const a = new Float32Array(Math.round(taxa * segundos));
  for (let i = 0; i < a.length; i++) a[i] = 0.5 * Math.sin((2 * Math.PI * hz * i) / taxa);
  return a;
}

describe('reamostrar', () => {
  it('48 kHz para 16 kHz mantém a duração e a frequência', () => {
    const entrada = seno(48_000, 440, 1);
    const saida = reamostrar(entrada, 48_000, 16_000);
    expect(saida.length).toBe(16_000);
    // Conta os cruzamentos por zero: 440 Hz dá cerca de 880 em 1 s.
    let cruzamentos = 0;
    for (let i = 1; i < saida.length; i++) if ((saida[i - 1] as number) < 0 !== (saida[i] as number) < 0) cruzamentos++;
    expect(cruzamentos).toBeGreaterThan(870);
    expect(cruzamentos).toBeLessThan(890);
  });

  it('44,1 kHz para 16 kHz tem o tamanho certo e o volume parecido', () => {
    const saida = reamostrar(seno(44_100, 300, 0.5), 44_100, 16_000);
    expect(saida.length).toBe(8_000);
    expect(nivelRms(saida)).toBeGreaterThan(0.3);
  });

  it('subir a taxa interpola', () => {
    const saida = reamostrar(Float32Array.from([0, 1]), 8_000, 16_000);
    expect(Array.from(saida)).toEqual([0, 0.5, 1, 1]);
  });

  it('mesma taxa devolve uma cópia; entrada vazia continua vazia', () => {
    const e = Float32Array.from([0.1, 0.2]);
    const s = reamostrar(e, 16_000, 16_000);
    expect(Array.from(s)).toEqual(Array.from(e));
    expect(s).not.toBe(e);
    expect(reamostrar(new Float32Array(0), 48_000, 16_000).length).toBe(0);
  });

  it('taxa inválida é erro', () => {
    expect(() => reamostrar(new Float32Array(4), 0, 16_000)).toThrow();
  });
});

describe('nivelRms, juntarPedacos, tempo', () => {
  it('silêncio tem nível zero e um tom tem nível maior', () => {
    expect(nivelRms(new Float32Array(100))).toBe(0);
    expect(nivelRms(new Float32Array(0))).toBe(0);
    expect(nivelRms(seno(16_000, 200, 0.2))).toBeCloseTo(0.3536, 2);
  });

  it('junta os pedaços na ordem e corta no limite', () => {
    const j = juntarPedacos([Float32Array.from([1, 2]), Float32Array.from([3, 4, 5])]);
    expect(Array.from(j)).toEqual([1, 2, 3, 4, 5]);
    expect(Array.from(juntarPedacos([Float32Array.from([1, 2]), Float32Array.from([3, 4, 5])], 4))).toEqual([1, 2, 3, 4]);
    expect(juntarPedacos([]).length).toBe(0);
  });

  it('duração e cronômetro', () => {
    expect(duracaoS(new Float32Array(32_000))).toBe(2);
    expect(textoTempo(0)).toBe('0:00');
    expect(textoTempo(3.9)).toBe('0:03');
    expect(textoTempo(70)).toBe('1:10');
  });
});

describe('WAV de ida e volta', () => {
  it('o que o app gera (PCM16) volta como amostras float, na mesma taxa', () => {
    const original = seno(24_000, 220, 0.25);
    const { audio, taxa } = decodificarWavPcm16(codificarWavPcm16(original, 24_000));
    expect(taxa).toBe(24_000);
    expect(audio.length).toBe(original.length);
    expect(Math.abs((audio[100] as number) - (original[100] as number))).toBeLessThan(0.001);
  });

  it('arquivo que não é WAV é erro', () => {
    expect(() => decodificarWavPcm16(new Uint8Array(100))).toThrow('WAV inválido');
  });
});
