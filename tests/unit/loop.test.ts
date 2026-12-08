import { describe, expect, it, vi } from 'vitest';
import { PAUSA_LOOP_MS, REPETICOES_OPCOES, REPETICOES_PADRAO, type PassoLoop, agendaDoLoop, executarLoop } from '../../src/shared/loop';

describe('agenda do loop', () => {
  it('padrão: 3 vezes, com pausa de 1,5 s depois de cada uma', () => {
    expect(REPETICOES_PADRAO).toBe(3);
    expect(PAUSA_LOOP_MS).toBe(1500);
    expect(REPETICOES_OPCOES).toEqual([3, 5, 10]);
    expect(agendaDoLoop(3)).toEqual([
      { tipo: 'tocar', vez: 1, de: 3 },
      { tipo: 'pausa', vez: 1, de: 3, ms: 1500 },
      { tipo: 'tocar', vez: 2, de: 3 },
      { tipo: 'pausa', vez: 2, de: 3, ms: 1500 },
      { tipo: 'tocar', vez: 3, de: 3 },
      { tipo: 'pausa', vez: 3, de: 3, ms: 1500 },
    ]);
  });

  it('5 e 10 vezes, e a pausa configurável', () => {
    expect(agendaDoLoop(5).filter((p) => p.tipo === 'tocar')).toHaveLength(5);
    const dez = agendaDoLoop(10, 2000);
    expect(dez).toHaveLength(20);
    expect(dez.at(-1)).toEqual({ tipo: 'pausa', vez: 10, de: 10, ms: 2000 });
  });

  it('valores absurdos viram valores razoáveis', () => {
    expect(agendaDoLoop(0).filter((p) => p.tipo === 'tocar')).toHaveLength(1);
    expect(agendaDoLoop(-4).filter((p) => p.tipo === 'tocar')).toHaveLength(1);
    expect(agendaDoLoop(1000).filter((p) => p.tipo === 'tocar')).toHaveLength(20);
    expect(agendaDoLoop(Number.NaN).filter((p) => p.tipo === 'tocar')).toHaveLength(3);
    expect(agendaDoLoop(2.9).filter((p) => p.tipo === 'tocar')).toHaveLength(2);
    const pausas = (ms: number) => agendaDoLoop(1, ms).filter((p): p is Extract<PassoLoop, { tipo: 'pausa' }> => p.tipo === 'pausa');
    expect(pausas(-5)[0]?.ms).toBe(0);
    expect(pausas(999_999)[0]?.ms).toBe(10_000);
    expect(pausas(Number.NaN)[0]?.ms).toBe(1500);
  });
});

describe('executar o loop', () => {
  function deps(sobreTocar: (vez: number) => 'ok' | 'cancelado' | 'erro' = () => 'ok') {
    const passos: string[] = [];
    let parado = false;
    const d = {
      passos,
      parar: () => {
        parado = true;
      },
      tocar: vi.fn(async (p: { vez: number }) => sobreTocar(p.vez)),
      esperar: vi.fn(async () => undefined),
      aoPasso: (p: PassoLoop) => passos.push(`${p.tipo}${p.vez}`),
      parado: () => parado,
    };
    return d;
  }

  it('toca N vezes, espera depois de cada uma e conclui', async () => {
    const d = deps();
    expect(await executarLoop(agendaDoLoop(3), d)).toBe('concluido');
    expect(d.tocar).toHaveBeenCalledTimes(3);
    expect(d.esperar).toHaveBeenCalledTimes(3);
    expect(d.esperar).toHaveBeenCalledWith(1500);
    expect(d.passos).toEqual(['tocar1', 'pausa1', 'tocar2', 'pausa2', 'tocar3', 'pausa3']);
  });

  it('"Parar" na pausa encerra sem tocar de novo', async () => {
    const d = deps();
    d.esperar.mockImplementation(async () => {
      if (d.passos.at(-1) === 'pausa2') d.parar();
    });
    expect(await executarLoop(agendaDoLoop(3), d)).toBe('parado');
    expect(d.tocar).toHaveBeenCalledTimes(2);
  });

  it('áudio cancelado (outro som ou botão Parar) encerra o loop', async () => {
    const d = deps((vez) => (vez === 2 ? 'cancelado' : 'ok'));
    expect(await executarLoop(agendaDoLoop(5), d)).toBe('parado');
    expect(d.tocar).toHaveBeenCalledTimes(2);
  });

  it('erro ao tocar encerra com erro, sem insistir', async () => {
    const d = deps((vez) => (vez === 1 ? 'erro' : 'ok'));
    expect(await executarLoop(agendaDoLoop(3), d)).toBe('erro');
    expect(d.tocar).toHaveBeenCalledTimes(1);
    expect(d.esperar).not.toHaveBeenCalled();
  });

  it('pausa de 0 ms não espera', async () => {
    const d = deps();
    expect(await executarLoop(agendaDoLoop(2, 0), d)).toBe('concluido');
    expect(d.esperar).not.toHaveBeenCalled();
  });

  it('parado antes de começar não toca nada', async () => {
    const d = deps();
    d.parar();
    expect(await executarLoop(agendaDoLoop(3), d)).toBe('parado');
    expect(d.tocar).not.toHaveBeenCalled();
  });
});
