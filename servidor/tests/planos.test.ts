import { describe, expect, it } from 'vitest';
import type { RegistroAssinatura } from '../src/banco/interface';
import {
  COTA_MODELO_AVANCADO,
  DIAS_CARENCIA,
  LIMITES,
  LIMITE_CODIGO,
  assinaturaPublica,
  escolherModelo,
  fimDaCarencia,
  montarUso,
  situacaoDaConta,
  temAcesso,
  tutorAvancadoDisponivel,
} from '../src/planos';

const DIA = 86_400_000;
const AGORA = new Date('2026-12-12T15:00:00.000Z');
const MODELOS = { economico: 'modelo-barato', avancado: 'modelo-forte' };

function assinatura(extra: Partial<RegistroAssinatura> = {}): RegistroAssinatura {
  return {
    id: 'sub_1',
    contaId: 'conta_1',
    plano: 'pro',
    ciclo: 'mensal',
    status: 'ativa',
    ateEm: new Date(AGORA.getTime() + 20 * DIA).toISOString(),
    atrasadaDesde: null,
    atualizadaEm: AGORA.toISOString(),
    ...extra,
  };
}

describe('limites dos planos', () => {
  it('Grátis: 10 por dia; Pro: 1500 por mês; Fluente: 3000 por mês', () => {
    expect(LIMITES.gratis).toEqual({ limiteDia: 10, limiteMes: null });
    expect(LIMITES.pro).toEqual({ limiteDia: null, limiteMes: 1500 });
    expect(LIMITES.fluente).toEqual({ limiteDia: null, limiteMes: 3000 });
    expect(LIMITE_CODIGO).toEqual({ porMinuto: 1, porHora: 5 });
    expect(DIAS_CARENCIA).toBe(7);
  });

  it('montarUso informa quando o contador diário volta a zero (meia-noite de São Paulo)', () => {
    expect(montarUso('gratis', 3, 40, AGORA)).toEqual({
      hoje: 3,
      limiteDia: 10,
      mes: 40,
      limiteMes: null,
      renovaEm: '2026-12-13T03:00:00.000Z',
    });
  });
});

describe('modelo do Fluente', () => {
  it('os 600 primeiros pedidos do mês usam o modelo avançado; do 601º em diante, o econômico', () => {
    expect(COTA_MODELO_AVANCADO).toBe(600);
    expect(escolherModelo('fluente', 1, MODELOS)).toBe('modelo-forte');
    expect(escolherModelo('fluente', 600, MODELOS)).toBe('modelo-forte');
    expect(escolherModelo('fluente', 601, MODELOS)).toBe('modelo-barato');
    expect(escolherModelo('fluente', 3000, MODELOS)).toBe('modelo-barato');
  });

  it('Grátis e Pro sempre usam o econômico', () => {
    expect(escolherModelo('gratis', 1, MODELOS)).toBe('modelo-barato');
    expect(escolherModelo('pro', 1, MODELOS)).toBe('modelo-barato');
  });

  it('tutorAvancado informa se o próximo pedido ainda cabe na cota', () => {
    expect(tutorAvancadoDisponivel('fluente', 0)).toBe(true);
    expect(tutorAvancadoDisponivel('fluente', 599)).toBe(true);
    expect(tutorAvancadoDisponivel('fluente', 600)).toBe(false);
    expect(tutorAvancadoDisponivel('pro', 0)).toBe(false);
    expect(tutorAvancadoDisponivel('gratis', 0)).toBe(false);
  });
});

describe('acesso ao plano pago por status', () => {
  it('ativa dá acesso; pendente nunca', () => {
    expect(temAcesso(assinatura(), AGORA)).toBe(true);
    expect(temAcesso(assinatura({ status: 'pendente' }), AGORA)).toBe(false);
    expect(temAcesso(null, AGORA)).toBe(false);
  });

  it('cancelada dá acesso só até `ateEm`', () => {
    const futura = assinatura({ status: 'cancelada', ateEm: new Date(AGORA.getTime() + DIA).toISOString() });
    const passada = assinatura({ status: 'cancelada', ateEm: new Date(AGORA.getTime() - 1).toISOString() });
    const semData = assinatura({ status: 'cancelada', ateEm: null });
    expect(temAcesso(futura, AGORA)).toBe(true);
    expect(temAcesso(passada, AGORA)).toBe(false);
    expect(temAcesso(semData, AGORA)).toBe(false);
    // No instante exato do fim, o acesso já acabou.
    expect(temAcesso(assinatura({ status: 'cancelada', ateEm: AGORA.toISOString() }), AGORA)).toBe(false);
  });

  it('atrasada dá acesso por 7 dias da primeira falha, e não depois', () => {
    const falha = AGORA.toISOString();
    const atrasada = assinatura({ status: 'atrasada', atrasadaDesde: falha });
    expect(fimDaCarencia(falha).toISOString()).toBe('2026-12-19T15:00:00.000Z');
    expect(temAcesso(atrasada, new Date(AGORA.getTime() + 6 * DIA))).toBe(true);
    expect(temAcesso(atrasada, new Date(AGORA.getTime() + 7 * DIA - 1))).toBe(true);
    expect(temAcesso(atrasada, new Date(AGORA.getTime() + 7 * DIA))).toBe(false);
    expect(temAcesso(atrasada, new Date(AGORA.getTime() + 7 * DIA + 1000))).toBe(false);
  });

  it('atrasada sem a data da primeira falha não dá acesso (sem a data não há como contar a carência)', () => {
    expect(temAcesso(assinatura({ status: 'atrasada', atrasadaDesde: null }), AGORA)).toBe(false);
  });
});

describe('plano da conta', () => {
  it('sem assinaturas: Grátis', () => {
    expect(situacaoDaConta([], AGORA)).toEqual({ plano: 'gratis', assinatura: null });
  });

  it('com duas assinaturas com acesso, vale a melhor (Fluente > Pro)', () => {
    const pro = assinatura({ id: 'sub_pro' });
    const fluente = assinatura({ id: 'sub_fluente', plano: 'fluente', atualizadaEm: '2026-01-01T00:00:00.000Z' });
    expect(situacaoDaConta([pro, fluente], AGORA)).toMatchObject({ plano: 'fluente', assinatura: { id: 'sub_fluente' } });
  });

  it('assinatura vencida: Grátis, mas a assinatura mais recente continua disponível para o app mostrar', () => {
    const velha = assinatura({ id: 'velha', status: 'cancelada', ateEm: '2026-01-01T00:00:00.000Z', atualizadaEm: '2026-01-01T00:00:00.000Z' });
    const recente = assinatura({ id: 'recente', status: 'cancelada', ateEm: '2026-11-01T00:00:00.000Z', atualizadaEm: '2026-11-01T00:00:00.000Z' });
    expect(situacaoDaConta([velha, recente], AGORA)).toMatchObject({ plano: 'gratis', assinatura: { id: 'recente' } });
  });

  it('atrasada fora da carência: Grátis; dentro da carência: plano pago', () => {
    const desde = new Date(AGORA.getTime() - 8 * DIA).toISOString();
    const vencida = assinatura({ status: 'atrasada', atrasadaDesde: desde });
    expect(situacaoDaConta([vencida], AGORA).plano).toBe('gratis');
    const emDia = assinatura({ status: 'atrasada', atrasadaDesde: new Date(AGORA.getTime() - 2 * DIA).toISOString() });
    expect(situacaoDaConta([emDia], AGORA).plano).toBe('pro');
  });

  it('a assinatura pública atrasada mostra o fim da carência em `ateEm`', () => {
    const desde = AGORA.toISOString();
    expect(assinaturaPublica(assinatura({ status: 'atrasada', atrasadaDesde: desde }))).toEqual({
      plano: 'pro',
      ciclo: 'mensal',
      status: 'atrasada',
      ateEm: '2026-12-19T15:00:00.000Z',
    });
    expect(assinaturaPublica(assinatura())?.ateEm).toBe(assinatura().ateEm);
    expect(assinaturaPublica(null)).toBeNull();
  });
});
