import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { RepositorioPalavras } from '../../src/main/palavras';
import { chaveDoTermo, filtrarPalavras, normalizarBusca } from '../../src/shared/texto';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ingles-palavras-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const nova = (termo: string, traducao = 'tradução', fraseOrigem = 'frase') => ({ termo, traducao, fraseOrigem });

describe('RepositorioPalavras', () => {
  it('começa vazio e adiciona com data e id', () => {
    const r = new RepositorioPalavras(dir, () => new Date('2026-12-06T12:00:00Z'));
    expect(r.listar()).toEqual([]);
    const res = r.salvar(nova('Nice to meet you', 'Prazer em conhecer você', 'Nice to meet you, Ana.'));
    expect(res.adicionado).toBe(true);
    expect(res.item.criadoEm).toBe('2026-12-06T12:00:00.000Z');
    expect(res.item.id).toBeTruthy();
    expect(r.listar()).toHaveLength(1);
  });

  it('não duplica: ignora maiúsculas, espaços e pontuação final', () => {
    const r = new RepositorioPalavras(dir);
    r.salvar(nova('I am great!'));
    for (const variante of ['i am great', '  I   AM  great! ', 'I am great.', '"I am great!"', 'I am great...']) {
      const res = r.salvar(nova(variante));
      expect(res.adicionado).toBe(false);
    }
    expect(r.listar()).toHaveLength(1);
    expect(r.existe('I AM GREAT')).toBe(true);
    expect(r.existe('I am good')).toBe(false);
  });

  it('trata apóstrofo curvo e reto como o mesmo', () => {
    const r = new RepositorioPalavras(dir);
    r.salvar(nova("That's awesome"));
    expect(r.salvar(nova('That’s awesome')).adicionado).toBe(false);
  });

  it('lista os mais recentes primeiro', () => {
    let t = 0;
    const r = new RepositorioPalavras(dir, () => new Date(2026, 11, 6, 12, 0, t++));
    r.salvar(nova('um'));
    r.salvar(nova('dois'));
    r.salvar(nova('três'));
    expect(r.listar().map((i) => i.termo)).toEqual(['três', 'dois', 'um']);
  });

  it('busca por termo, tradução e frase, sem acento e sem diferenciar maiúsculas', () => {
    const r = new RepositorioPalavras(dir);
    r.salvar(nova('awesome', 'incrível', "That's awesome."));
    r.salvar(nova('tell me more', 'me conta mais', 'Tell me more.'));
    expect(r.buscar('INCRIVEL').map((i) => i.termo)).toEqual(['awesome']);
    expect(r.buscar('me conta')).toHaveLength(1);
    expect(r.buscar('tell')).toHaveLength(1);
    expect(r.buscar('')).toHaveLength(2);
    expect(r.buscar('zzz')).toHaveLength(0);
  });

  it('remove por id e avisa quando o id não existe', () => {
    const r = new RepositorioPalavras(dir);
    const { item } = r.salvar(nova('hello'));
    expect(r.remover('nao-existe')).toBe(false);
    expect(r.remover(item.id)).toBe(true);
    expect(r.listar()).toEqual([]);
    // depois de removida, pode salvar de novo
    expect(r.salvar(nova('hello')).adicionado).toBe(true);
  });

  it('persiste em disco e recarrega', () => {
    const r1 = new RepositorioPalavras(dir);
    r1.salvar(nova('hello', 'olá'));
    const r2 = new RepositorioPalavras(dir);
    expect(r2.listar().map((i) => i.termo)).toEqual(['hello']);
  });

  it('grava de forma atômica: sem arquivos temporários sobrando', () => {
    const r = new RepositorioPalavras(dir);
    r.salvar(nova('a'));
    r.salvar(nova('b'));
    expect(readdirSync(dir).filter((f) => f.endsWith('.tmp'))).toEqual([]);
    expect(JSON.parse(readFileSync(join(dir, 'palavras.json'), 'utf8')).itens).toHaveLength(2);
  });

  it('arquivo corrompido: começa vazio e guarda uma cópia, sem lançar', () => {
    writeFileSync(join(dir, 'palavras.json'), '{"itens": [ {oops');
    const r = new RepositorioPalavras(dir, () => new Date(1234));
    expect(r.listar()).toEqual([]);
    expect(existsSync(join(dir, 'palavras.corrompido-1234.json'))).toBe(true);
    // e continua funcionando
    expect(r.salvar(nova('ok')).adicionado).toBe(true);
    expect(new RepositorioPalavras(dir).listar()).toHaveLength(1);
  });

  it('arquivo com formato inesperado também é tratado como corrompido', () => {
    writeFileSync(join(dir, 'palavras.json'), JSON.stringify({ outra: 'coisa' }));
    expect(new RepositorioPalavras(dir).listar()).toEqual([]);
  });

  it('descarta itens inválidos e duplicados já gravados', () => {
    writeFileSync(
      join(dir, 'palavras.json'),
      JSON.stringify({
        versao: 1,
        itens: [
          { id: 'a', termo: 'hello', traducao: 'olá', fraseOrigem: '', criadoEm: '2026-01-01T00:00:00Z' },
          { id: 'b', termo: 'Hello!', traducao: 'olá', fraseOrigem: '', criadoEm: '2026-01-02T00:00:00Z' },
          { id: 'c', termo: '', traducao: 'x' },
          42,
          null,
        ],
      }),
    );
    expect(new RepositorioPalavras(dir).listar().map((i) => i.id)).toEqual(['a']);
  });

  it('rejeita palavra sem termo ou sem tradução', () => {
    const r = new RepositorioPalavras(dir);
    expect(() => r.salvar(nova('   '))).toThrow();
    expect(() => r.salvar(nova('hello', '  '))).toThrow();
    expect(() => r.salvar(nova('!!!'))).toThrow();
  });

  it('avisa quem escuta a cada mudança', () => {
    const r = new RepositorioPalavras(dir);
    const vistos: number[] = [];
    r.aoAlterar((itens) => vistos.push(itens.length));
    const { item } = r.salvar(nova('a'));
    r.salvar(nova('a')); // duplicada: não muda
    r.remover(item.id);
    expect(vistos).toEqual([1, 0]);
  });
});

describe('RepositorioPalavras: revisão, lote e migração', () => {
  const relogio = (d: Date) => () => d;
  const HOJE = new Date(2026, 11, 7, 12, 0, 0);

  it('palavra nova entra com a primeira revisão para amanhã e sobrevive a reabrir', () => {
    const r = new RepositorioPalavras(dir, relogio(HOJE));
    const { item } = r.salvar(nova('Nice'));
    expect(item.revisao).toEqual({ proxima: '2026-12-08', nivel: 0 });
    const r2 = new RepositorioPalavras(dir, relogio(HOJE));
    expect(r2.listar()[0]?.revisao).toEqual({ proxima: '2026-12-08', nivel: 0 });
    expect(JSON.parse(readFileSync(join(dir, 'palavras.json'), 'utf8')).versao).toBe(2);
  });

  it('salvarLote não duplica (caixa, espaços), conta só as novas e grava uma vez', () => {
    const r = new RepositorioPalavras(dir, relogio(HOJE));
    r.salvar(nova('The check'));
    const antes = r.listar().length;
    const novos = r.salvarLote('Could I have the check?', [
      { termo: 'Could I have', traducao: 'Posso pedir' },
      { termo: '  the   CHECK ', traducao: 'a conta' },
      { termo: 'Could I have', traducao: 'de novo' },
      { termo: '', traducao: 'vazio' },
    ]);
    expect(novos).toBe(1);
    expect(r.listar()).toHaveLength(antes + 1);
    expect(r.salvarLote('x', [{ termo: 'could i have', traducao: 'y' }])).toBe(0);
  });

  it('revisar grava a nova agenda; id desconhecido devolve null', () => {
    const r = new RepositorioPalavras(dir, relogio(HOJE));
    const { item } = r.salvar(nova('Nice'));
    const novo = r.revisar(item.id, 'sabia');
    expect(novo?.revisao).toMatchObject({ proxima: '2026-12-08', nivel: 1, ultimaResposta: 'sabia' });
    expect(new RepositorioPalavras(dir, relogio(HOJE)).listar()[0]?.revisao.nivel).toBe(1);
    expect(r.revisar('nao-existe', 'sabia')).toBeNull();
  });

  it('migra o arquivo da versão 1 sem perder nada: todas vencem hoje e fica uma cópia', () => {
    const v1 = {
      versao: 1,
      itens: [
        { id: 'a', termo: 'Nice', traducao: 'Legal', fraseOrigem: 'Nice!', criadoEm: '2026-12-01T10:00:00.000Z' },
        { id: 'b', termo: 'Check', traducao: 'Conta', fraseOrigem: '', criadoEm: '2026-12-02T10:00:00.000Z' },
      ],
    };
    writeFileSync(join(dir, 'palavras.json'), JSON.stringify(v1));
    const r = new RepositorioPalavras(dir, relogio(HOJE));
    expect(r.listar().map((i) => i.id)).toEqual(['a', 'b']);
    expect(r.listar().every((i) => i.revisao.proxima === '2026-12-07' && i.revisao.nivel === 0)).toBe(true);
    const disco = JSON.parse(readFileSync(join(dir, 'palavras.json'), 'utf8'));
    expect(disco.versao).toBe(2);
    expect(disco.itens[0].revisao).toEqual({ proxima: '2026-12-07', nivel: 0 });
    expect(JSON.parse(readFileSync(join(dir, 'palavras.v1.json'), 'utf8'))).toEqual(v1);
    // abrir de novo não migra outra vez nem muda nada
    const r2 = new RepositorioPalavras(dir, relogio(new Date(2026, 11, 20)));
    expect(r2.listar()[0]?.revisao.proxima).toBe('2026-12-07');
  });
});

describe('texto compartilhado', () => {
  it('chaveDoTermo', () => {
    expect(chaveDoTermo('  Hello,  World!! ')).toBe('hello, world');
    expect(chaveDoTermo('"Nice to meet you."')).toBe('nice to meet you');
  });
  it('normalizarBusca', () => {
    expect(normalizarBusca('  Você  Está ÓTIMO ')).toBe('voce esta otimo');
  });
  it('filtrarPalavras sem consulta devolve tudo', () => {
    const itens = [{ id: '1', termo: 'a', traducao: 'b', fraseOrigem: 'c', criadoEm: '', revisao: { proxima: '2026-01-01', nivel: 0 } }];
    expect(filtrarPalavras(itens, '  ')).toHaveLength(1);
  });
});
