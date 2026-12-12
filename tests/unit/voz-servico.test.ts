import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cofreDeTeste } from '../../src/main/cofre';
import { ConfigMain } from '../../src/main/config';
import { CacheVoz } from '../../src/main/voz/cache';
import { FISH_MODELO, FISH_URL, sintetizarFish } from '../../src/main/voz/fish';
import { ServicoVoz } from '../../src/main/voz/index';
import type { MotorKokoro } from '../../src/main/voz/kokoro';
import { VozNativa } from '../../src/main/voz/nativo';
import { codificarWavPcm16, concatenarAudio, dividirEmFrases, wavSilencioso } from '../../src/main/voz/wav';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ingles-voz-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function kokoroFalso(estado: 'pronto' | 'carregando' | 'falhou' = 'pronto') {
  const m = {
    estadoAtual: estado,
    estado: () => m.estadoAtual,
    preparar: vi.fn(async () => undefined),
    sintetizar: vi.fn(async () => Buffer.from('RIFFkokoro')),
  };
  return m satisfies MotorKokoro & Record<string, unknown>;
}

function montar(opcoes: { env?: NodeJS.ProcessEnv; kokoro?: ReturnType<typeof kokoroFalso>; fish?: () => Promise<Buffer | null>; prefs?: Parameters<ConfigMain['salvarPreferencias']>[0] } = {}) {
  const env = opcoes.env ?? {};
  const config = new ConfigMain({ dir, cofre: cofreDeTeste(), env });
  if (opcoes.prefs) config.salvarPreferencias(opcoes.prefs);
  const kokoro = opcoes.kokoro ?? kokoroFalso();
  const fish = vi.fn(opcoes.fish ?? (async () => Buffer.from('ID3fish')));
  const servico = new ServicoVoz({ config, kokoro, fish, env, log: () => undefined, nativa: new VozNativa('darwin', (() => { throw new Error('não deve rodar'); }) as never) });
  return { servico, kokoro, fish, config };
}

const COM_FISH = { FISH_API_KEY: 'fish-chave-123', FISH_VOICE_ID: 'voz-abc' };

describe('ServicoVoz: cadeia e fallbacks', () => {
  it('automática com Kokoro pronto: toca Kokoro', async () => {
    const { servico, config } = montar();
    const r = await servico.falar('Hello there');
    expect(r).toMatchObject({ tipo: 'audio', motor: 'kokoro', mime: 'audio/wav' });
    expect(config.publica().ultimoMotorVoz).toBe('kokoro');
  });

  it('Kokoro ainda baixando: cai na voz do sistema já e deixa o download seguir', async () => {
    const kokoro = kokoroFalso('carregando');
    const { servico } = montar({ kokoro });
    const r = await servico.falar('Hello');
    expect(r).toMatchObject({ tipo: 'sistema' });
    expect(kokoro.preparar).toHaveBeenCalled();
    expect(kokoro.sintetizar).not.toHaveBeenCalled();
  });

  it('Kokoro falha ao sintetizar: usa a Fish se configurada', async () => {
    const kokoro = kokoroFalso();
    kokoro.sintetizar.mockRejectedValueOnce(new Error('onnx quebrou'));
    const { servico, fish } = montar({ kokoro, env: COM_FISH });
    const r = await servico.falar('Hello');
    expect(r).toMatchObject({ tipo: 'audio', motor: 'fish', mime: 'audio/mpeg' });
    expect(fish).toHaveBeenCalledOnce();
  });

  it('Fish não configurada nunca é chamada', async () => {
    const kokoro = kokoroFalso('falhou');
    const { servico, fish } = montar({ kokoro, env: { FISH_API_KEY: 'so-a-chave' } });
    expect((await servico.falar('Hello')).tipo).toBe('sistema');
    expect(fish).not.toHaveBeenCalled();
  });

  it('Fish escolhida: vem antes do Kokoro; se falhar, usa o Kokoro', async () => {
    const { servico, kokoro, fish } = montar({ env: COM_FISH, prefs: { voz: 'fish' }, fish: async () => null });
    const r = await servico.falar('Hello');
    expect(fish).toHaveBeenCalledOnce();
    expect(r).toMatchObject({ motor: 'kokoro' });
    expect(kokoro.sintetizar).toHaveBeenCalledOnce();
  });

  it('tudo falhando: sempre sobra a voz do sistema', async () => {
    const { servico } = montar({ kokoro: kokoroFalso('falhou'), env: COM_FISH, fish: async () => null });
    expect((await servico.falar('Hello')).tipo).toBe('sistema');
  });

  it('preferência "sistema" não chama Kokoro nem Fish', async () => {
    const { servico, kokoro, fish } = montar({ env: COM_FISH, prefs: { voz: 'sistema' } });
    expect((await servico.falar('Hello')).tipo).toBe('sistema');
    expect(kokoro.sintetizar).not.toHaveBeenCalled();
    expect(fish).not.toHaveBeenCalled();
  });

  it('usa o cache por texto, voz e velocidade', async () => {
    const { servico, kokoro, config } = montar();
    await servico.falar('Hello');
    await servico.falar('Hello');
    expect(kokoro.sintetizar).toHaveBeenCalledTimes(1);
    config.salvarPreferencias({ velocidade: 0.8 });
    await servico.falar('Hello');
    expect(kokoro.sintetizar).toHaveBeenCalledTimes(2);
    config.salvarPreferencias({ vozKokoro: 'am_michael' });
    await servico.falar('Hello');
    expect(kokoro.sintetizar).toHaveBeenCalledTimes(3);
    expect(kokoro.sintetizar).toHaveBeenLastCalledWith('Hello', 'am_michael', 0.8);
  });

  it('INGLES_VOZ=falsa: áudio falso, sem Kokoro nem Fish', async () => {
    const { servico, kokoro, fish, config } = montar({ env: { ...COM_FISH, INGLES_VOZ: 'falsa' } });
    const r = await servico.falar('Hello');
    expect(r).toMatchObject({ tipo: 'audio', motor: 'falsa' });
    expect(kokoro.sintetizar).not.toHaveBeenCalled();
    expect(fish).not.toHaveBeenCalled();
    expect(config.publica().ultimoMotorVoz).toBe('falsa');
    servico.preaquecer();
    expect(kokoro.preparar).not.toHaveBeenCalled();
  });

  it('texto vazio devolve erro', async () => {
    const { servico } = montar();
    expect((await servico.falar('   ')).tipo).toBe('erro');
  });

  it('pré-aquece o Kokoro, exceto quando a preferência é a voz do sistema', () => {
    const a = montar();
    a.servico.preaquecer();
    expect(a.kokoro.preparar).toHaveBeenCalled();
    const b = montar({ prefs: { voz: 'sistema' } });
    b.servico.preaquecer();
    expect(b.kokoro.preparar).not.toHaveBeenCalled();
  });

  it('falarNativo sem comando disponível devolve erro amigável', async () => {
    const { servico } = montar();
    const r = await servico.falarNativo('Hello');
    expect(r).toMatchObject({ tipo: 'erro' });
  });
});

describe('sintetizarFish', () => {
  const cred = { chave: 'CHAVE-FISH-SECRETA-123', voiceId: 'id-da-voz' };

  it('monta o pedido como a API espera', async () => {
    const fetcher = vi.fn(async () => new Response(new Uint8Array([1, 2, 3]), { status: 200 }));
    const r = await sintetizarFish('Hello', cred, { fetcher });
    expect(r).toEqual(Buffer.from([1, 2, 3]));
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(FISH_URL);
    expect(init.method).toBe('POST');
    const h = init.headers as Record<string, string>;
    expect(h.Authorization).toBe('Bearer CHAVE-FISH-SECRETA-123');
    expect(h.model).toBe(FISH_MODELO);
    expect(JSON.parse(init.body as string)).toEqual({ text: 'Hello', reference_id: 'id-da-voz', format: 'mp3' });
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('falhas viram null sem vazar a chave no log', async () => {
    const logs: string[] = [];
    const log = (l: string) => logs.push(l);
    expect(await sintetizarFish('x', cred, { fetcher: async () => new Response('erro com CHAVE-FISH-SECRETA-123', { status: 401 }), log })).toBeNull();
    expect(await sintetizarFish('x', cred, { fetcher: async () => { throw new Error('falha com Bearer CHAVE-FISH-SECRETA-123'); }, log })).toBeNull();
    expect(await sintetizarFish('x', cred, { fetcher: async () => new Response(new Uint8Array(0), { status: 200 }), log })).toBeNull();
    expect(logs.length).toBeGreaterThan(0);
    expect(logs.join('\n')).not.toContain('CHAVE-FISH-SECRETA-123');
  });

  it('estoura o tempo limite', async () => {
    const fetcher = (_u: string, init: RequestInit) =>
      new Promise<Response>((_res, rej) => init.signal?.addEventListener('abort', () => rej(new DOMException('timeout', 'TimeoutError'))));
    expect(await sintetizarFish('x', cred, { fetcher, timeoutMs: 20, log: () => undefined })).toBeNull();
  });
});

describe('WAV e cache', () => {
  it('codifica PCM16 mono com cabeçalho correto', () => {
    const wav = codificarWavPcm16(new Float32Array([0, 1, -1, 0.5]), 24000);
    expect(wav.toString('ascii', 0, 4)).toBe('RIFF');
    expect(wav.toString('ascii', 8, 12)).toBe('WAVE');
    expect(wav.readUInt16LE(20)).toBe(1); // PCM
    expect(wav.readUInt16LE(22)).toBe(1); // mono
    expect(wav.readUInt32LE(24)).toBe(24000);
    expect(wav.readUInt16LE(34)).toBe(16);
    expect(wav.readUInt32LE(40)).toBe(8);
    expect(wav.length).toBe(44 + 8);
    expect(wav.readInt16LE(46)).toBe(32767);
    expect(wav.readInt16LE(48)).toBe(-32768);
  });

  it('limita amostras fora de -1..1', () => {
    const wav = codificarWavPcm16(new Float32Array([5, -5]), 8000);
    expect(wav.readInt16LE(44)).toBe(32767);
    expect(wav.readInt16LE(46)).toBe(-32768);
  });

  it('wavSilencioso é um WAV válido', () => {
    expect(wavSilencioso().toString('ascii', 0, 4)).toBe('RIFF');
  });

  it('concatena trechos', () => {
    expect(Array.from(concatenarAudio([new Float32Array([1, 2]), new Float32Array([3])]))).toEqual([1, 2, 3]);
  });

  it('divide texto longo em frases sem passar do limite', () => {
    const longo = Array.from({ length: 40 }, (_, i) => `This is sentence number ${i}.`).join(' ');
    const partes = dividirEmFrases(longo, 100);
    expect(partes.length).toBeGreaterThan(5);
    expect(partes.every((p) => p.length <= 100)).toBe(true);
    expect(partes.join(' ')).toBe(longo);
    expect(dividirEmFrases('   ')).toEqual([]);
    expect(dividirEmFrases('a'.repeat(700), 280).every((p) => p.length <= 280)).toBe(true);
  });

  it('cache: expulsa o mais antigo ao passar do limite', () => {
    const c = new CacheVoz<string>(2, 1000);
    c.guardar('a', 'A', 10);
    c.guardar('b', 'B', 10);
    c.obter('a'); // a fica mais recente
    c.guardar('c', 'C', 10);
    expect(c.obter('b')).toBeUndefined();
    expect(c.obter('a')).toBe('A');
    expect(c.obter('c')).toBe('C');
  });

  it('cache: expulsa por tamanho e a chave muda com texto, voz e velocidade', () => {
    const c = new CacheVoz<string>(10, 25);
    c.guardar('a', 'A', 10);
    c.guardar('b', 'B', 10);
    c.guardar('c', 'C', 10);
    expect(c.tamanho).toBe(2);
    const k = (t: string, v = 'af', s = 1) => CacheVoz.chave('kokoro', v, s, t);
    expect(k('x')).toBe(k('x'));
    expect(new Set([k('x'), k('y'), k('x', 'am'), k('x', 'af', 1.1)]).size).toBe(4);
  });
});
