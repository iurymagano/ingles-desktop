import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cliqueDaBandeja } from '../../src/main/clique-bandeja';
import { ArmazemJanelas } from '../../src/main/estado-janelas';
import { ficarDentro, posicaoPadraoBolinha, posicaoPadraoChat, posicaoSeVisivel } from '../../src/main/geometria';
import { materialDaJanela } from '../../src/main/material';

const tela = { x: 0, y: 25, width: 1440, height: 875 };

describe('geometria', () => {
  it('a bolinha fica no canto inferior direito da área útil, com 16px de margem', () => {
    expect(posicaoPadraoBolinha(tela)).toEqual({ x: 1440 - 56 - 16, y: 25 + 875 - 56 - 16 });
  });

  it('respeita a origem da área útil (monitor deslocado, barra de tarefas no topo)', () => {
    const outra = { x: -1920, y: 40, width: 1920, height: 1000 };
    expect(posicaoPadraoBolinha(outra)).toEqual({ x: -56 - 16, y: 40 + 1000 - 56 - 16 });
  });

  it('o chat abre perto do canto superior direito', () => {
    const p = posicaoPadraoChat(tela, 400, 640);
    expect(p.x).toBe(1440 - 400 - 16);
    expect(p.y).toBeGreaterThanOrEqual(tela.y);
    expect(p.y + 640).toBeLessThanOrEqual(tela.y + tela.height);
  });

  it('mantém a posição lembrada se ainda estiver visível e descarta se o monitor sumiu', () => {
    const lembrada = { x: 100, y: 100, width: 400, height: 640 };
    expect(posicaoSeVisivel(lembrada, [tela])).toEqual(lembrada);
    const noMonitorQueSumiu = { x: 3000, y: 100, width: 400, height: 640 };
    expect(posicaoSeVisivel(noMonitorQueSumiu, [tela])).toBeNull();
    const meioFora = { x: 1300, y: 100, width: 400, height: 640 };
    expect(posicaoSeVisivel(meioFora, [tela])).toBeNull();
  });

  it('ficarDentro puxa a janela de volta para a área útil', () => {
    const r = ficarDentro({ x: 5000, y: -200, width: 56, height: 56 }, tela);
    expect(r).toMatchObject({ x: 1440 - 56, y: 25 });
  });
});

describe('material da janela', () => {
  it('mac usa vibrancy', () => {
    expect(materialDaJanela('darwin', false, '25.5.0')).toBe('vibrancy');
  });
  it('Windows 11 22H2+ usa acrílico; Windows 10 e Linux usam o fundo reserva', () => {
    expect(materialDaJanela('win32', false, '10.0.22631')).toBe('acrylic');
    expect(materialDaJanela('win32', false, '10.0.19045')).toBe('reserva');
    expect(materialDaJanela('linux', false, '6.8.0')).toBe('reserva');
  });
  it('fundo sólido vence em qualquer sistema', () => {
    for (const p of ['darwin', 'win32', 'linux'] as const) expect(materialDaJanela(p, true, '10.0.22631')).toBe('solido');
  });
});

describe('ArmazemJanelas', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'ingles-janelas-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('começa com o padrão: sem bolinha e sempre no topo ligado', () => {
    const a = new ArmazemJanelas(dir);
    expect(a.dados).toMatchObject({ chat: null, bolinha: null, modoBolinha: false, sempreNoTopo: true });
  });

  it('grava e relê posição e interruptores', () => {
    const a = new ArmazemJanelas(dir);
    a.atualizar({ chat: { x: 10, y: 20, width: 400, height: 640 }, modoBolinha: true, sempreNoTopo: false }, true);
    const b = new ArmazemJanelas(dir);
    expect(b.dados).toMatchObject({
      chat: { x: 10, y: 20, width: 400, height: 640 },
      modoBolinha: true,
      sempreNoTopo: false,
    });
    expect(JSON.parse(readFileSync(join(dir, 'janelas.json'), 'utf8')).versao).toBe(1);
  });

  it('arquivo corrompido ou com valores absurdos volta ao padrão sem quebrar', () => {
    writeFileSync(join(dir, 'janelas.json'), '{ isso nao e json');
    expect(new ArmazemJanelas(dir).dados.modoBolinha).toBe(false);
    writeFileSync(join(dir, 'janelas.json'), JSON.stringify({ chat: { x: 'a', y: 1, width: 5, height: 5 }, bolinha: { x: null } }));
    const c = new ArmazemJanelas(dir);
    expect(c.dados.chat).toBeNull();
    expect(c.dados.bolinha).toBeNull();
  });
});

describe('cliqueDaBandeja', () => {
  it('no mac e no Linux o clique abre o menu; no Windows alterna o chat', () => {
    expect(cliqueDaBandeja('darwin')).toBe('menu');
    expect(cliqueDaBandeja('linux')).toBe('menu');
    expect(cliqueDaBandeja('win32')).toBe('alternar-chat');
  });
});
