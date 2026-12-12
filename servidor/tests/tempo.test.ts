import { describe, expect, it } from 'vitest';
import { diaSaoPaulo, inicioDoDia, inicioDoMes, proximaMeiaNoite } from '../src/tempo';

describe('dia e mês em America/Sao_Paulo', () => {
  it('o dia vira às 03:00 UTC (UTC-3, sem horário de verão desde 2019)', () => {
    expect(diaSaoPaulo(new Date('2026-12-13T02:59:59.999Z'))).toBe('2026-12-12');
    expect(diaSaoPaulo(new Date('2026-12-13T03:00:00.000Z'))).toBe('2026-12-13');
    expect(diaSaoPaulo(new Date('2026-12-12T00:00:00.000Z'))).toBe('2026-12-11');
  });

  it('a virada do mês e do ano segue o relógio de São Paulo, não o UTC', () => {
    expect(diaSaoPaulo(new Date('2026-12-01T02:59:59Z'))).toBe('2026-11-30');
    expect(diaSaoPaulo(new Date('2026-12-01T03:00:00Z'))).toBe('2026-12-01');
    expect(diaSaoPaulo(new Date('2027-01-01T02:59:59Z'))).toBe('2026-12-31');
    expect(diaSaoPaulo(new Date('2027-01-01T03:00:00Z'))).toBe('2027-01-01');
    expect(inicioDoMes('2026-11-30')).toBe('2026-11-01');
    expect(inicioDoMes('2026-12-01')).toBe('2026-12-01');
  });

  it('inicioDoDia e proximaMeiaNoite devolvem 03:00 UTC', () => {
    expect(inicioDoDia('2026-12-13').toISOString()).toBe('2026-12-13T03:00:00.000Z');
    expect(proximaMeiaNoite(new Date('2026-12-12T15:00:00Z')).toISOString()).toBe('2026-12-13T03:00:00.000Z');
    // Exatamente à meia-noite local, o próximo reinício é só no dia seguinte.
    expect(proximaMeiaNoite(new Date('2026-12-13T03:00:00Z')).toISOString()).toBe('2026-12-14T03:00:00.000Z');
    expect(proximaMeiaNoite(new Date('2026-12-31T20:00:00Z')).toISOString()).toBe('2027-01-01T03:00:00.000Z');
  });
});
