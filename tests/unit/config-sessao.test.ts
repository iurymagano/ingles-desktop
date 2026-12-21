import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cofreDeTeste } from '../../src/main/cofre';
import { ConfigMain, type SessaoGuardada } from '../../src/main/config';
import { esquecerSegredos, sanitizar } from '../../src/main/tutor/sanitizar';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ingles-sessao-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  esquecerSegredos();
});

const SESSAO: SessaoGuardada = {
  tokenAcesso: 'acesso-de-teste-1234567890',
  tokenRenovacao: 'renovacao-de-teste-0987654321',
  expiraEm: '2026-12-12T13:00:00.000Z',
  email: 'ana@exemplo.com',
};

describe('ConfigMain: sessão da conta no cofre', () => {
  it('guarda cifrada, sobrevive a reabrir o app e não aparece em texto puro no disco', () => {
    const c = new ConfigMain({ dir, cofre: cofreDeTeste(), env: {} });
    expect(c.lerSessaoConta()).toBeNull();
    expect(c.guardarSessaoConta(SESSAO)).toBe(true);
    const disco = readFileSync(join(dir, 'segredos.json'), 'utf8');
    expect(disco).not.toContain(SESSAO.tokenAcesso);
    expect(disco).not.toContain(SESSAO.tokenRenovacao);
    expect(disco).not.toContain('ana@exemplo.com');
    expect(new ConfigMain({ dir, cofre: cofreDeTeste(), env: {} }).lerSessaoConta()).toEqual(SESSAO);
  });

  it('sem cofre no sistema não grava nada e avisa (false)', () => {
    const c = new ConfigMain({ dir, cofre: cofreDeTeste(false), env: {} });
    expect(c.guardarSessaoConta(SESSAO)).toBe(false);
    expect(c.lerSessaoConta()).toBeNull();
    expect(() => readFileSync(join(dir, 'segredos.json'), 'utf8')).toThrow();
  });

  it('apagar tira a sessão e deixa a chave da voz online em paz', () => {
    const c = new ConfigMain({ dir, cofre: cofreDeTeste(), env: {} });
    c.salvarSegredo('fishChave', 'chave-da-voz-de-teste');
    c.guardarSessaoConta(SESSAO);
    c.apagarSessaoConta();
    const depois = new ConfigMain({ dir, cofre: cofreDeTeste(), env: {} });
    expect(depois.lerSessaoConta()).toBeNull();
    expect(depois.obterFishChave()).toBe('chave-da-voz-de-teste');
  });

  it('salvar e remover a chave da voz online não apaga a sessão', () => {
    const c = new ConfigMain({ dir, cofre: cofreDeTeste(), env: {} });
    c.guardarSessaoConta(SESSAO);
    c.salvarSegredo('fishChave', 'chave-da-voz-de-teste');
    c.removerSegredo('fishChave');
    expect(new ConfigMain({ dir, cofre: cofreDeTeste(), env: {} }).lerSessaoConta()).toEqual(SESSAO);
  });

  it('arquivo adulterado ou fora do formato vira "sem login", sem quebrar o app', () => {
    const cofre = cofreDeTeste();
    writeFileSync(join(dir, 'segredos.json'), JSON.stringify({ sessaoConta: cofre.cifrar('{"tokenAcesso":1}').toString('base64') }));
    expect(new ConfigMain({ dir, cofre, env: {} }).lerSessaoConta()).toBeNull();
    writeFileSync(join(dir, 'segredos.json'), JSON.stringify({ sessaoConta: 'isto não é base64 cifrado' }));
    expect(new ConfigMain({ dir, cofre, env: {} }).lerSessaoConta()).toBeNull();
  });

  it('os tokens passam a ser mascarados nos logs assim que a sessão é lida ou guardada', () => {
    const c = new ConfigMain({ dir, cofre: cofreDeTeste(), env: {} });
    c.guardarSessaoConta(SESSAO);
    expect(sanitizar(`token ${SESSAO.tokenAcesso} / ${SESSAO.tokenRenovacao}`)).toBe('token *** / ***');
    esquecerSegredos();
    new ConfigMain({ dir, cofre: cofreDeTeste(), env: {} });
    expect(sanitizar(SESSAO.tokenRenovacao)).toBe('***');
  });

  it('mesmo sem cofre, os tokens da sessão em memória são mascarados', () => {
    const c = new ConfigMain({ dir, cofre: cofreDeTeste(false), env: {} });
    c.guardarSessaoConta(SESSAO);
    expect(sanitizar(SESSAO.tokenAcesso)).toBe('***');
  });
});
