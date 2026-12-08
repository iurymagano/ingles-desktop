import { describe, expect, it } from 'vitest';
import {
  aplicarResposta,
  criadaHoje,
  dadosDePalavraNova,
  dataLocal,
  dataValida,
  diasEntre,
  normalizarRevisao,
  proximaRevisao,
  somarDias,
  textoProximaRevisao,
  vencidasHoje,
} from '../../src/shared/revisao';
import type { DadosRevisao, ItemPalavra } from '../../src/shared/tipos';

const HOJE = '2026-12-07';

describe('datas', () => {
  it('dataLocal usa o dia local', () => {
    expect(dataLocal(new Date(2026, 11, 7, 23, 59))).toBe('2026-12-07');
    expect(dataLocal(new Date(2026, 0, 3, 0, 1))).toBe('2026-01-03');
  });
  it('somarDias atravessa mês e ano', () => {
    expect(somarDias('2026-12-31', 1)).toBe('2027-01-01');
    expect(somarDias('2026-02-27', 3)).toBe('2026-03-02');
    expect(somarDias(HOJE, 30)).toBe('2027-01-06');
  });
  it('diasEntre e dataValida', () => {
    expect(diasEntre('2026-12-07', '2026-12-10')).toBe(3);
    expect(dataValida('2026-02-30')).toBe(false);
    expect(dataValida('ontem')).toBe(false);
    expect(dataValida('2026-12-07')).toBe(true);
  });
});

describe('agenda da revisão', () => {
  it('palavra nova só vence amanhã', () => {
    expect(dadosDePalavraNova(HOJE)).toEqual({ proxima: '2026-12-08', nivel: 0 });
  });

  it('Sabia sobe 1, 3, 7, 14, 30 dias e fica em 30', () => {
    let d: DadosRevisao = { proxima: HOJE, nivel: 0 };
    const dias: number[] = [];
    for (let i = 0; i < 7; i++) {
      d = aplicarResposta(d, 'sabia', HOJE);
      dias.push(diasEntre(HOJE, d.proxima));
    }
    expect(dias).toEqual([1, 3, 7, 14, 30, 30, 30]);
    expect(d.ultimaResposta).toBe('sabia');
    expect(d.ultimaData).toBe(HOJE);
  });

  it('Errei volta hoje e zera; errar de novo no mesmo dia empurra para amanhã', () => {
    const alto: DadosRevisao = { proxima: HOJE, nivel: 3 };
    const a = aplicarResposta(alto, 'errei', HOJE);
    expect(a).toMatchObject({ proxima: HOJE, nivel: 0, ultimaResposta: 'errei' });
    const b = aplicarResposta(a, 'errei', HOJE);
    expect(b.proxima).toBe('2026-12-08');
  });

  it('Difícil volta amanhã e recua um degrau (nunca abaixo de 0)', () => {
    expect(aplicarResposta({ proxima: HOJE, nivel: 3 }, 'dificil', HOJE)).toMatchObject({ proxima: '2026-12-08', nivel: 2 });
    expect(aplicarResposta({ proxima: HOJE, nivel: 0 }, 'dificil', HOJE).nivel).toBe(0);
  });

  it('vencidasHoje inclui atrasadas e exclui futuras', () => {
    const it = (id: string, proxima: string) => ({ id, revisao: { proxima, nivel: 0 } });
    expect(vencidasHoje([it('a', '2026-12-01'), it('b', HOJE), it('c', '2026-12-08')], HOJE).map((i) => i.id)).toEqual(['a', 'b']);
  });

  it('proximaRevisao e o texto', () => {
    const itens = [
      { revisao: { proxima: '2026-12-12', nivel: 1 } },
      { revisao: { proxima: '2026-12-09', nivel: 1 } },
    ] as ItemPalavra[];
    expect(proximaRevisao(itens, HOJE)).toEqual({ data: '2026-12-09', dias: 2 });
    expect(proximaRevisao([], HOJE)).toBeNull();
    expect(textoProximaRevisao(0)).toBe('hoje');
    expect(textoProximaRevisao(1)).toBe('amanhã');
    expect(textoProximaRevisao(5)).toBe('em 5 dias');
  });

  it('normalizarRevisao aceita o válido e recupera o estranho', () => {
    expect(normalizarRevisao({ proxima: '2026-12-20', nivel: 2, ultimaData: '2026-12-06', ultimaResposta: 'sabia' }, HOJE)).toEqual({
      proxima: '2026-12-20',
      nivel: 2,
      ultimaData: '2026-12-06',
      ultimaResposta: 'sabia',
    });
    expect(normalizarRevisao(undefined, HOJE)).toEqual({ proxima: HOJE, nivel: 0 });
    expect(normalizarRevisao({ proxima: 'lixo', nivel: 2 }, HOJE)).toEqual({ proxima: HOJE, nivel: 0 });
    expect(normalizarRevisao({ proxima: '2026-12-20', nivel: 99 }, HOJE).nivel).toBe(5);
    expect(normalizarRevisao({ proxima: '2026-12-20', nivel: -4, ultimaResposta: 'x' }, HOJE)).toEqual({ proxima: '2026-12-20', nivel: 0 });
  });

  it('criadaHoje usa o dia local', () => {
    const agora = new Date(2026, 11, 7, 10, 0, 0);
    expect(criadaHoje(agora.toISOString(), HOJE)).toBe(true);
    expect(criadaHoje(new Date(2026, 11, 6, 23, 0, 0).toISOString(), HOJE)).toBe(false);
    expect(criadaHoje('', HOJE)).toBe(false);
  });
});
