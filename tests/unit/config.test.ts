import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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

describe('ConfigMain: segredos da voz online', () => {
  it('guarda cifrado e nunca expõe o valor na visão pública', () => {
    const c = new ConfigMain({ dir, cofre: cofreDeTeste(), env: {} });
    expect(c.publica().fishChave).toBe('nao-configurada');
    expect(c.salvarSegredo('fishChave', SEGREDO)).toEqual({ ok: true });
    expect(c.publica().fishChave).toBe('configurada');
    expect(c.publica().fishChaveOrigem).toBe('preferencias');
    expect(JSON.stringify(c.publica())).not.toContain(SEGREDO);
    expect(c.obterFishChave()).toBe(SEGREDO);
    // o arquivo em disco não tem o valor em texto puro
    const disco = readFileSync(join(dir, 'segredos.json'), 'utf8');
    expect(disco).not.toContain(SEGREDO);
    // e sobrevive a reabrir o app
    const c2 = new ConfigMain({ dir, cofre: cofreDeTeste(), env: {} });
    expect(c2.obterFishChave()).toBe(SEGREDO);
  });

  it('a variável de ambiente tem prioridade sobre o valor salvo', () => {
    const c = new ConfigMain({ dir, cofre: cofreDeTeste(), env: {} });
    c.salvarSegredo('fishChave', 'chave-das-preferencias');
    const c2 = new ConfigMain({ dir, cofre: cofreDeTeste(), env: { FISH_API_KEY: 'chave-do-ambiente' } });
    expect(c2.obterFishChave()).toBe('chave-do-ambiente');
    expect(c2.publica().fishChaveOrigem).toBe('ambiente');
  });

  it('informa a origem de cada segredo da Fish (ambiente, preferências ou nenhuma)', () => {
    expect(new ConfigMain({ dir, cofre: cofreDeTeste(), env: {} }).publica().fishChaveOrigem).toBeNull();
    const c = new ConfigMain({ dir, cofre: cofreDeTeste(), env: { FISH_API_KEY: 'chave-do-ambiente' } });
    c.salvarSegredo('fishVoiceId', 'voz-salva');
    const p = c.publica();
    expect(p.fishChaveOrigem).toBe('ambiente');
    expect(p.fishVoiceIdOrigem).toBe('preferencias');
  });

  it('sem cofre (Linux sem keyring): não grava em texto puro e orienta a usar as variáveis da voz online', () => {
    const c = new ConfigMain({ dir, cofre: cofreDeTeste(false), env: {} });
    const r = c.salvarSegredo('fishChave', SEGREDO);
    expect(r.ok).toBe(false);
    expect(r.mensagem).toContain('FISH_API_KEY');
    expect(r.mensagem).not.toContain('ANTHROPIC');
    expect(c.publica().criptoDisponivel).toBe(false);
    expect(c.obterFishChave()).toBeNull();
    expect(() => readFileSync(join(dir, 'segredos.json'))).toThrow(); // nada foi escrito
  });

  it('recusa valor vazio e valor absurdo', () => {
    const c = new ConfigMain({ dir, cofre: cofreDeTeste(), env: {} });
    expect(c.salvarSegredo('fishChave', '   ').ok).toBe(false);
    expect(c.salvarSegredo('fishChave', 'x'.repeat(500)).ok).toBe(false);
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

describe('ConfigMain: sem chave própria do tutor', () => {
  it('não existe campo nem leitura de chave da Anthropic, nem modelo, na visão pública', () => {
    const c = new ConfigMain({ dir, cofre: cofreDeTeste(), env: { ANTHROPIC_API_KEY: SEGREDO, AI_MODEL: 'claude-opus-5-5' } });
    const publica = c.publica() as unknown as Record<string, unknown>;
    for (const campo of ['chaveClaude', 'chaveClaudeOrigem', 'modelo', 'modeloPadrao', 'modeloPorAmbiente']) {
      expect(publica).not.toHaveProperty(campo);
    }
    expect(JSON.stringify(publica)).not.toContain(SEGREDO);
    expect(c).not.toHaveProperty('obterChaveClaude');
    expect(c).not.toHaveProperty('modeloEfetivo');
  });

  it('a chave antiga que sobrou no cofre é apagada ao abrir, uma vez, sem mexer nos outros segredos', () => {
    const cofre = cofreDeTeste();
    const antigo = {
      claude: cofre.cifrar(SEGREDO).toString('base64'),
      fishChave: cofre.cifrar('chave-da-voz').toString('base64'),
    };
    writeFileSync(join(dir, 'segredos.json'), JSON.stringify(antigo));
    const c = new ConfigMain({ dir, cofre, env: {} });
    const depois = JSON.parse(readFileSync(join(dir, 'segredos.json'), 'utf8')) as Record<string, string>;
    expect(depois).not.toHaveProperty('claude');
    expect(depois.fishChave).toBe(antigo.fishChave);
    expect(c.obterFishChave()).toBe('chave-da-voz');
    // o valor antigo não aparece em lugar nenhum do arquivo
    expect(readFileSync(join(dir, 'segredos.json'), 'utf8')).not.toContain(antigo.claude);
    // reabrir não muda mais nada
    const antesDeReabrir = readFileSync(join(dir, 'segredos.json'), 'utf8');
    new ConfigMain({ dir, cofre, env: {} });
    expect(readFileSync(join(dir, 'segredos.json'), 'utf8')).toBe(antesDeReabrir);
  });

  it('a chave antiga também sai quando é o único segredo do arquivo', () => {
    const cofre = cofreDeTeste();
    writeFileSync(join(dir, 'segredos.json'), JSON.stringify({ claude: cofre.cifrar(SEGREDO).toString('base64') }));
    new ConfigMain({ dir, cofre, env: {} });
    expect(JSON.parse(readFileSync(join(dir, 'segredos.json'), 'utf8'))).toEqual({});
  });

  it('a chave antiga não é impressa nem registrada no log durante a limpeza', () => {
    const cofre = cofreDeTeste();
    writeFileSync(join(dir, 'segredos.json'), JSON.stringify({ claude: cofre.cifrar(SEGREDO).toString('base64') }));
    const saidas: string[] = [];
    const log = vi.spyOn(console, 'log').mockImplementation((...a) => void saidas.push(a.join(' ')));
    const erro = vi.spyOn(console, 'error').mockImplementation((...a) => void saidas.push(a.join(' ')));
    try {
      new ConfigMain({ dir, cofre, env: {} });
    } finally {
      log.mockRestore();
      erro.mockRestore();
    }
    expect(saidas.join('\n')).not.toContain(SEGREDO);
  });

  it('sem a chave antiga, o arquivo de segredos não é reescrito', () => {
    const cofre = cofreDeTeste();
    const texto = JSON.stringify({ fishChave: cofre.cifrar('chave-da-voz').toString('base64') });
    writeFileSync(join(dir, 'segredos.json'), `${texto}\n`);
    new ConfigMain({ dir, cofre, env: {} });
    expect(readFileSync(join(dir, 'segredos.json'), 'utf8')).toBe(`${texto}\n`);
  });
});

describe('ConfigMain: preferências', () => {
  it('valida e limita os valores salvos', () => {
    const c = new ConfigMain({ dir, cofre: cofreDeTeste(), env: {} });
    c.salvarPreferencias({ velocidade: 9, voz: 'inventada' as never, vozKokoro: 'nao_existe' });
    expect(c.velocidade).toBe(1.25);
    expect(c.voz).toBe('auto');
    expect(c.vozKokoro).toBe('af_heart');
    c.salvarPreferencias({ velocidade: 0.1 });
    expect(c.velocidade).toBe(0.5);
  });

  it('o modelo guardado por versões antigas é ignorado e some do arquivo ao salvar', () => {
    writeFileSync(join(dir, 'preferencias.json'), JSON.stringify({ versao: 1, voz: 'sistema', modelo: 'claude-opus-5-5' }));
    const c = new ConfigMain({ dir, cofre: cofreDeTeste(), env: {} });
    c.salvarPreferencias({ fundoSolido: true });
    expect(JSON.parse(readFileSync(join(dir, 'preferencias.json'), 'utf8'))).not.toHaveProperty('modelo');
    expect(c.voz).toBe('sistema');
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
