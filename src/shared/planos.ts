// O que as telas mostram sobre os planos pagos. Os preços vêm de PRECOS (contrato); os limites ficam aqui
// porque o contrato só devolve o limite do plano atual. São os do servidor: docs/api-servidor.md e
// servidor/src/planos.ts. Se mudarem lá, mude aqui (o teste tests/unit/conta-textos.test.ts lembra).
import { PRECOS, type Ciclo, type Plano, type PlanoPago } from './api-servidor';

export const LIMITE_DIA_GRATIS = 10;

export interface DadosPlano {
  nome: string;
  /** Teto de uso justo por mês. */
  limiteMes: number;
  /** Pedidos do mês atendidos pelo tutor avançado (só no Fluente). */
  limiteAvancado: number | null;
}

export const PLANOS_PAGOS: Record<PlanoPago, DadosPlano> = {
  pro: { nome: 'Pro', limiteMes: 1500, limiteAvancado: null },
  fluente: { nome: 'Fluente', limiteMes: 3000, limiteAvancado: 600 },
};

export const ORDEM_PLANOS: readonly PlanoPago[] = ['pro', 'fluente'];

const NOMES: Record<Plano, string> = { gratis: 'Grátis', pro: 'Pro', fluente: 'Fluente' };

export function nomeDoPlano(plano: Plano): string {
  return NOMES[plano];
}

/** Total por ciclo, em centavos. */
export function precoDoPlano(plano: PlanoPago, ciclo: Ciclo): number {
  return PRECOS[plano][ciclo];
}

/** Quanto o plano anual sai por mês, em centavos (arredondado). */
export function mensalidadeDoAnual(plano: PlanoPago): number {
  return Math.round(PRECOS[plano].anual / 12);
}

/** Quanto o anual economiza sobre 12 mensalidades, em pontos percentuais inteiros. */
export function economiaDoAnual(plano: PlanoPago): number {
  const cheio = PRECOS[plano].mensal * 12;
  return Math.round((1 - PRECOS[plano].anual / cheio) * 100);
}
