import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cofreDeTeste } from '../../src/main/cofre';
import { ConfigMain } from '../../src/main/config';
import { CacheVoz } from '../../src/main/voz/cache';
import { ServicoVoz } from '../../src/main/voz/index';
import type { MotorKokoro } from '../../src/main/voz/kokoro';
import { VozNativa } from '../../src/main/voz/nativo';
import {
  PAUSA_TODAS_MAX,
  PRESETS_VELOCIDADE,
  VELOCIDADE_MAX,
  VELOCIDADE_MIN,
  VELOCIDADE_PADRAO,
  textoPausa,
  textoVelocidade,
} from '../../src/shared/vozes';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ingles-vel-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function novoConfig(env: NodeJS.ProcessEnv = {}): ConfigMain {
  return new ConfigMain({ dir, cofre: cofreDeTeste(), env });
}

describe('velocidade da fala: texto e faixa', () => {
  it('escreve com vírgula, uma casa quando dá e duas quando precisa', () => {
    expect(textoVelocidade(0.85)).toBe('0,85x');
    expect(textoVelocidade(0.6)).toBe('0,6x');
    expect(textoVelocidade(0.75)).toBe('0,75x');
    expect(textoVelocidade(0.9)).toBe('0,9x');
    expect(textoVelocidade(1)).toBe('1,0x');
    expect(textoVelocidade(1.25)).toBe('1,25x');
    expect(textoVelocidade(0.5)).toBe('0,5x');
  });

  it('faixa de 0,5x a 1,25x, com padrão 0,85x e os quatro atalhos dentro dela', () => {
    expect([VELOCIDADE_MIN, VELOCIDADE_MAX, VELOCIDADE_PADRAO]).toEqual([0.5, 1.25, 0.85]);
    expect(PRESETS_VELOCIDADE.map((p) => p.valor)).toEqual([0.6, 0.75, 0.9, 1]);
    expect(PRESETS_VELOCIDADE.map((p) => p.rotulo)).toEqual(['Bem devagar', 'Devagar', 'Normal', 'Natural']);
    for (const p of PRESETS_VELOCIDADE) {
      expect(p.valor).toBeGreaterThanOrEqual(VELOCIDADE_MIN);
      expect(p.valor).toBeLessThanOrEqual(VELOCIDADE_MAX);
    }
  });

  it('texto da pausa', () => {
    expect(textoPausa(0)).toBe('sem pausa');
    expect(textoPausa(0.25)).toBe('0,25 s');
    expect(textoPausa(1)).toBe('1 s');
    expect(textoPausa(2.5)).toBe('2,5 s');
  });
});

describe('velocidade da fala: preferência', () => {
  it('quem nunca mexeu fica com 0,85x', () => {
    expect(novoConfig().velocidade).toBe(0.85);
    expect(novoConfig().publica().velocidade).toBe(0.85);
  });

  it('não migra quem já tinha 1,0 salvo', () => {
    writeFileSync(join(dir, 'preferencias.json'), JSON.stringify({ versao: 1, velocidade: 1, voz: 'auto' }));
    expect(novoConfig().velocidade).toBe(1);
  });

  it('limita a 0,5x e 1,25x e arredonda a duas casas', () => {
    const c = novoConfig();
    c.salvarPreferencias({ velocidade: 5 });
    expect(c.velocidade).toBe(1.25);
    c.salvarPreferencias({ velocidade: 0.01 });
    expect(c.velocidade).toBe(0.5);
    c.salvarPreferencias({ velocidade: 0.8333 });
    expect(c.velocidade).toBe(0.83);
  });

  it('pausa do "Ouvir todas": padrão de 0,25 s, de 0 a 3 s', () => {
    const c = novoConfig();
    expect(c.pausaTodas).toBe(0.25);
    c.salvarPreferencias({ pausaTodas: 99 });
    expect(c.pausaTodas).toBe(PAUSA_TODAS_MAX);
    c.salvarPreferencias({ pausaTodas: -4 });
    expect(c.pausaTodas).toBe(0);
    c.salvarPreferencias({ pausaTodas: 1.5 });
    expect(novoConfig().publica().pausaTodas).toBe(1.5);
  });
});

describe('velocidade da fala: o áudio sai já na velocidade escolhida', () => {
  function montar() {
    const env = { FISH_API_KEY: 'fish-chave-123', FISH_VOICE_ID: 'voz-abc' };
    const config = novoConfig(env);
    const kokoro = {
      estado: () => 'pronto' as const,
      preparar: vi.fn(async () => undefined),
      sintetizar: vi.fn(async () => Buffer.from('RIFFkokoro')),
    } satisfies MotorKokoro;
    const fish = vi.fn(async () => Buffer.from('ID3fish'));
    const servico = new ServicoVoz({
      config,
      kokoro,
      fish,
      env,
      log: () => undefined,
      nativa: new VozNativa('darwin', (() => { throw new Error('não deve rodar'); }) as never),
    });
    return { config, kokoro, fish, servico };
  }

  it('o Kokoro recebe a velocidade do padrão novo e a que o usuário escolhe', async () => {
    const { servico, kokoro, config } = montar();
    const r = await servico.falar('Nice to meet you');
    expect(kokoro.sintetizar).toHaveBeenLastCalledWith('Nice to meet you', 'af_heart', 0.85);
    // O Kokoro já gerou na velocidade: o navegador toca em 1x (senão ficaria lento duas vezes).
    expect(r).toMatchObject({ tipo: 'audio', motor: 'kokoro', velocidadeReproducao: 1 });
    config.salvarPreferencias({ velocidade: 0.6 });
    await servico.falar('Nice to meet you');
    expect(kokoro.sintetizar).toHaveBeenLastCalledWith('Nice to meet you', 'af_heart', 0.6);
    expect(kokoro.sintetizar).toHaveBeenCalledTimes(2);
  });

  it('cada velocidade vira uma entrada própria no cache (e a mesma velocidade reaproveita)', async () => {
    const { servico, kokoro, config } = montar();
    for (const v of [0.6, 0.75, 0.9, 1, 0.6, 0.75]) {
      config.salvarPreferencias({ velocidade: v });
      await servico.falar('Same phrase');
    }
    expect(kokoro.sintetizar).toHaveBeenCalledTimes(4);
  });

  it('a chave do cache distingue as velocidades do controle fino', () => {
    const passos: number[] = [];
    for (let v = VELOCIDADE_MIN; v <= VELOCIDADE_MAX + 1e-9; v += 0.05) passos.push(Math.round(v * 100) / 100);
    const chaves = new Set(passos.map((v) => CacheVoz.chave('kokoro', 'af_heart', v, 'texto')));
    expect(chaves.size).toBe(passos.length);
    // Ruído de ponto flutuante não cria entrada nova.
    expect(CacheVoz.chave('kokoro', 'af_heart', 0.1 + 0.2 + 0.55, 'texto')).toBe(CacheVoz.chave('kokoro', 'af_heart', 0.85, 'texto'));
  });

  it('Fish gera uma vez (velocidade 1) e toca na taxa escolhida', async () => {
    const { servico, fish, config } = montar();
    config.salvarPreferencias({ voz: 'fish', velocidade: 0.75 });
    const a = await servico.falar('Hello');
    config.salvarPreferencias({ velocidade: 0.6 });
    const b = await servico.falar('Hello');
    expect(fish).toHaveBeenCalledTimes(1);
    expect(a).toMatchObject({ tipo: 'audio', motor: 'fish', velocidadeReproducao: 0.75 });
    expect(b).toMatchObject({ tipo: 'audio', motor: 'fish', velocidadeReproducao: 0.6 });
  });

  it('voz do sistema recebe a taxa escolhida', async () => {
    const { servico, config } = montar();
    config.salvarPreferencias({ voz: 'sistema', velocidade: 0.7 });
    expect(await servico.falar('Hello')).toEqual({ tipo: 'sistema', velocidade: 0.7 });
  });
});
