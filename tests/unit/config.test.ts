import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cofreDeTeste, cofreDoElectron } from '../../src/main/cofre';
import { ConfigMain } from '../../src/main/config';
import { esquecerSegredos } from '../../src/main/tutor/sanitizar';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ingles-config-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  esquecerSegredos();
});

// Montada em partes para não parecer uma chave real (o GitHub barra push com chave).
const SEGREDO = ['sk', 'ant', 'teste', 'falsa', 'config', '0000'].join('-');

describe('ConfigMain: chaves', () => {
  it('guarda cifrada e nunca expõe o valor na visão pública', () => {
    const c = new ConfigMain({ dir, cofre: cofreDeTeste(), env: {} });
    expect(c.publica().chaveClaude).toBe('nao-configurada');
    expect(c.salvarSegredo('claude', SEGREDO)).toEqual({ ok: true });
    expect(c.publica().chaveClaude).toBe('configurada');
    expect(c.publica().chaveClaudeOrigem).toBe('preferencias');
    expect(JSON.stringify(c.publica())).not.toContain(SEGREDO);
    expect(c.obterChaveClaude()).toBe(SEGREDO);
    // o arquivo em disco não tem o valor em texto puro
    const disco = readFileSync(join(dir, 'segredos.json'), 'utf8');
    expect(disco).not.toContain(SEGREDO);
    // e sobrevive a reabrir o app
    const c2 = new ConfigMain({ dir, cofre: cofreDeTeste(), env: {} });
    expect(c2.obterChaveClaude()).toBe(SEGREDO);
  });

  it('a variável de ambiente tem prioridade sobre a chave salva', () => {
    const c = new ConfigMain({ dir, cofre: cofreDeTeste(), env: {} });
    c.salvarSegredo('claude', 'chave-das-preferencias');
    const c2 = new ConfigMain({ dir, cofre: cofreDeTeste(), env: { ANTHROPIC_API_KEY: 'chave-do-ambiente' } });
    expect(c2.obterChaveClaude()).toBe('chave-do-ambiente');
    expect(c2.publica().chaveClaudeOrigem).toBe('ambiente');
  });

  it('informa a origem de cada segredo da Fish (ambiente, preferências ou nenhuma)', () => {
    const c = new ConfigMain({ dir, cofre: cofreDeTeste(), env: { FISH_API_KEY: 'chave-do-ambiente' } });
    c.salvarSegredo('fishVoiceId', 'voz-salva');
    const p = c.publica();
    expect(p.fishChaveOrigem).toBe('ambiente');
    expect(p.fishVoiceIdOrigem).toBe('preferencias');
    expect(p.chaveClaudeOrigem).toBeNull();
  });

  it('sem cofre (Linux sem keyring): não grava em texto puro e orienta a usar a variável', () => {
    const c = new ConfigMain({ dir, cofre: cofreDeTeste(false), env: {} });
    const r = c.salvarSegredo('claude', SEGREDO);
    expect(r.ok).toBe(false);
    expect(r.mensagem).toContain('ANTHROPIC_API_KEY');
    expect(c.publica().criptoDisponivel).toBe(false);
    expect(c.obterChaveClaude()).toBeNull();
    expect(() => readFileSync(join(dir, 'segredos.json'))).toThrow(); // nada foi escrito
  });

  it('recusa valor vazio e valor absurdo', () => {
    const c = new ConfigMain({ dir, cofre: cofreDeTeste(), env: {} });
    expect(c.salvarSegredo('claude', '   ').ok).toBe(false);
    expect(c.salvarSegredo('claude', 'x'.repeat(500)).ok).toBe(false);
  });

  it('remove o segredo', () => {
    const c = new ConfigMain({ dir, cofre: cofreDeTeste(), env: {} });
    c.salvarSegredo('fishChave', 'abc123456');
    c.removerSegredo('fishChave');
    expect(c.obterFishChave()).toBeNull();
  });

  it('a Fish só conta como configurada com chave e id', () => {
    const c = new ConfigMain({ dir, cofre: cofreDeTeste(), env: { FISH_API_KEY: 'k1234567' } });
    expect(c.publica().fishChave).toBe('configurada');
    expect(c.publica().fishVoiceId).toBe('nao-configurado');
    expect(c.obterFishVoiceId()).toBeNull();
  });
});

describe('ConfigMain: preferências', () => {
  it('modelo: padrão, preferências e AI_MODEL (nessa ordem de força)', () => {
    expect(new ConfigMain({ dir, cofre: cofreDeTeste(), env: {} }).modeloEfetivo()).toBe('claude-sonnet-5-5');
    const c = new ConfigMain({ dir, cofre: cofreDeTeste(), env: {} });
    c.salvarPreferencias({ modelo: 'claude-opus-5-5' });
    expect(c.modeloEfetivo()).toBe('claude-opus-5-5');
    const c2 = new ConfigMain({ dir, cofre: cofreDeTeste(), env: { AI_MODEL: 'claude-haiku-4-5' } });
    expect(c2.modeloEfetivo()).toBe('claude-haiku-4-5');
    expect(c2.publica().modeloPorAmbiente).toBe(true);
  });

  it('valida e limita os valores salvos', () => {
    const c = new ConfigMain({ dir, cofre: cofreDeTeste(), env: {} });
    c.salvarPreferencias({ velocidade: 9, voz: 'inventada' as never, vozKokoro: 'nao_existe', modelo: 'modelo com espaço!' });
    expect(c.velocidade).toBe(1.25);
    expect(c.voz).toBe('auto');
    expect(c.vozKokoro).toBe('af_heart');
    expect(c.modeloEfetivo()).toBe('claude-sonnet-5-5');
    c.salvarPreferencias({ velocidade: 0.1 });
    expect(c.velocidade).toBe(0.5);
  });

  it('persiste e relê as preferências', () => {
    const c = new ConfigMain({ dir, cofre: cofreDeTeste(), env: {} });
    c.salvarPreferencias({ voz: 'sistema', velocidade: 0.85, vozKokoro: 'am_michael', fundoSolido: true });
    const c2 = new ConfigMain({ dir, cofre: cofreDeTeste(), env: {} });
    expect(c2.publica()).toMatchObject({ voz: 'sistema', velocidade: 0.85, vozKokoro: 'am_michael', fundoSolido: true });
  });
});

describe('ConfigMain: palavras automáticas', () => {
  it('vem ligada por padrão, desliga, persiste e volta a ligar', () => {
    const c = new ConfigMain({ dir, cofre: cofreDeTeste(), env: {} });
    expect(c.palavrasAuto).toBe(true);
    expect(c.publica().palavrasAuto).toBe(true);
    c.salvarPreferencias({ palavrasAuto: false });
    expect(new ConfigMain({ dir, cofre: cofreDeTeste(), env: {} }).palavrasAuto).toBe(false);
    c.salvarPreferencias({ palavrasAuto: true });
    expect(new ConfigMain({ dir, cofre: cofreDeTeste(), env: {} }).palavrasAuto).toBe(true);
  });

  it('arquivo de preferências antigo, sem o campo, fica ligado', () => {
    writeFileSync(join(dir, 'preferencias.json'), JSON.stringify({ versao: 1, voz: 'sistema' }));
    expect(new ConfigMain({ dir, cofre: cofreDeTeste(), env: {} }).palavrasAuto).toBe(true);
  });
});

describe('cofreDoElectron', () => {
  const safe = (disp: boolean, backend?: string) => ({
    isEncryptionAvailable: () => disp,
    encryptString: (t: string) => Buffer.from(t),
    decryptString: (b: Buffer) => b.toString(),
    ...(backend ? { getSelectedStorageBackend: () => backend } : {}),
  });

  it('mac e Windows: disponível quando o sistema diz que sim', () => {
    expect(cofreDoElectron(safe(true), 'darwin').disponivel()).toBe(true);
    expect(cofreDoElectron(safe(true), 'win32').disponivel()).toBe(true);
    expect(cofreDoElectron(safe(false), 'darwin').disponivel()).toBe(false);
  });

  it('Linux: o backend "basic_text" não é cofre de verdade', () => {
    expect(cofreDoElectron(safe(true, 'basic_text'), 'linux').disponivel()).toBe(false);
    expect(cofreDoElectron(safe(true, 'gnome_libsecret'), 'linux').disponivel()).toBe(true);
    expect(cofreDoElectron(safe(true, 'kwallet5'), 'linux').disponivel()).toBe(true);
    expect(cofreDoElectron(safe(true), 'linux').disponivel()).toBe(false);
  });

  it('não lança se o safeStorage falhar', () => {
    const quebrado = { ...safe(true), isEncryptionAvailable: () => { throw new Error('x'); } };
    expect(cofreDoElectron(quebrado, 'darwin').disponivel()).toBe(false);
  });
});
