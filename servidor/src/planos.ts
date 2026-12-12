/**
 * Limites e regras dos planos. Os valores são provisórios (docs/api-servidor.md) e ficam só aqui,
 * para serem revistos depois de medir o custo real.
 */
import type { Assinatura, Plano, PlanoPago, Uso } from './app-compartilhado';
import type { LimiteFalhas, LimitesCodigo, RegistroAssinatura } from './banco/interface';
import { proximaMeiaNoite } from './tempo';

export interface LimitesDoPlano {
  /** Pedidos por dia; null = sem limite diário. */
  limiteDia: number | null;
  /** Teto mensal de uso justo; null = sem teto. */
  limiteMes: number | null;
}

export const LIMITES: Record<Plano, LimitesDoPlano> = {
  gratis: { limiteDia: 10, limiteMes: null },
  pro: { limiteDia: null, limiteMes: 1500 },
  fluente: { limiteDia: null, limiteMes: 3000 },
};

export const NOME_DO_PLANO: Record<Plano, string> = { gratis: 'Grátis', pro: 'Pro', fluente: 'Fluente' };

/** No Fluente, os primeiros pedidos do mês usam o modelo avançado; depois, o econômico. */
export const COTA_MODELO_AVANCADO = 600;

/** Pedidos de código de login: no máximo 1 por minuto e 5 por hora, por e-mail e por IP. */
export const LIMITE_CODIGO: LimitesCodigo = { porMinuto: 1, porHora: 5 };

/**
 * Código de login errado, três limites ao mesmo tempo (sem eles um código de 6 dígitos poderia ser adivinhado aos poucos):
 * - par e-mail + IP: 5 erros em 15 minutos bloqueiam aquele par por 15 minutos. É o limite do dia a dia e, por ser do par,
 *   quem erra de outro lugar não trava a pessoa de verdade;
 * - só e-mail, bem mais alto: 30 erros em 1 hora bloqueiam o e-mail por 1 hora (cobre quem troca de IP a cada tentativa);
 * - só IP, somando todos os e-mails: 20 erros em 1 hora bloqueiam o IP por 1 hora (cobre quem testa vários e-mails).
 */
export const LIMITE_FALHAS_ENTRAR_PAR: LimiteFalhas = { maximo: 5, janelaSegundos: 15 * 60, bloqueioSegundos: 15 * 60 };
export const LIMITE_FALHAS_ENTRAR_EMAIL: LimiteFalhas = { maximo: 30, janelaSegundos: 60 * 60, bloqueioSegundos: 60 * 60 };
export const LIMITE_FALHAS_ENTRAR_IP: LimiteFalhas = { maximo: 20, janelaSegundos: 60 * 60, bloqueioSegundos: 60 * 60 };

/** Renovação de sessão com token inválido: 10 erros em 15 minutos para o mesmo IP bloqueiam esse IP por 15 minutos. */
export const LIMITE_FALHAS_RENOVAR: LimiteFalhas = { maximo: 10, janelaSegundos: 15 * 60, bloqueioSegundos: 15 * 60 };

/** Com o pagamento atrasado, o plano pago vale por mais este tanto de dias, contados da primeira falha. */
export const DIAS_CARENCIA = 7;
const MS_DIA = 24 * 60 * 60 * 1000;

export const MODELO_ECONOMICO_PADRAO = 'claude-haiku-5-5';
export const MODELO_AVANCADO_PADRAO = 'claude-sonnet-5-5';

export interface ModelosIa {
  economico: string;
  avancado: string;
}

/**
 * Modelo de um pedido. `pedidosNoMes` já inclui o pedido atual (o contador sobe antes da chamada),
 * então o 600º do Fluente ainda é avançado e o 601º já é econômico.
 */
export function escolherModelo(plano: Plano, pedidosNoMes: number, modelos: ModelosIa): string {
  return plano === 'fluente' && pedidosNoMes <= COTA_MODELO_AVANCADO ? modelos.avancado : modelos.economico;
}

/** Informativo para o app: o próximo pedido do Fluente ainda cabe na cota do modelo avançado? */
export function tutorAvancadoDisponivel(plano: Plano, pedidosNoMes: number): boolean {
  return plano === 'fluente' && pedidosNoMes < COTA_MODELO_AVANCADO;
}

export function montarUso(plano: Plano, hoje: number, mes: number, agora: Date): Uso {
  const { limiteDia, limiteMes } = LIMITES[plano];
  return { hoje, limiteDia, mes, limiteMes, renovaEm: proximaMeiaNoite(agora).toISOString() };
}

/** Fim da carência de uma assinatura atrasada: sete dias depois da primeira falha de pagamento. */
export function fimDaCarencia(atrasadaDesde: string): Date {
  return new Date(new Date(atrasadaDesde).getTime() + DIAS_CARENCIA * MS_DIA);
}

/**
 * Quando a assinatura dá acesso ao plano pago:
 * - ativa: sempre;
 * - cancelada (para o fim do período): até a data `ateEm`;
 * - atrasada (cobrança recusada): durante a carência de 7 dias desde a primeira falha;
 * - pendente: nunca (o pagamento ainda não entrou).
 */
export function temAcesso(a: Pick<RegistroAssinatura, 'status' | 'ateEm' | 'atrasadaDesde'> | null, agora: Date): boolean {
  if (!a) return false;
  switch (a.status) {
    case 'ativa':
      return true;
    case 'cancelada':
      return a.ateEm !== null && new Date(a.ateEm).getTime() > agora.getTime();
    case 'atrasada':
      return a.atrasadaDesde !== null && fimDaCarencia(a.atrasadaDesde).getTime() > agora.getTime();
    default:
      return false;
  }
}

const POSICAO: Record<PlanoPago, number> = { pro: 1, fluente: 2 };

export interface SituacaoDaConta {
  plano: Plano;
  /** A assinatura que explica o plano; sem acesso, a mais recente (para o app mostrar o que houve). */
  assinatura: RegistroAssinatura | null;
}

export function situacaoDaConta(registros: RegistroAssinatura[], agora: Date): SituacaoDaConta {
  const comAcesso = registros.filter((r) => temAcesso(r, agora));
  const melhor = [...comAcesso].sort(
    (a, b) => POSICAO[b.plano] - POSICAO[a.plano] || b.atualizadaEm.localeCompare(a.atualizadaEm),
  )[0];
  if (melhor) return { plano: melhor.plano, assinatura: melhor };
  const recente = [...registros].sort((a, b) => b.atualizadaEm.localeCompare(a.atualizadaEm))[0] ?? null;
  return { plano: 'gratis', assinatura: recente };
}

/** A assinatura como o app vê. Atrasada: `ateEm` é o fim da carência, quando o plano volta ao Grátis. */
export function assinaturaPublica(a: RegistroAssinatura | null): Assinatura | null {
  if (!a) return null;
  const ateEm = a.status === 'atrasada' && a.atrasadaDesde ? fimDaCarencia(a.atrasadaDesde).toISOString() : a.ateEm;
  return { plano: a.plano, ciclo: a.ciclo, status: a.status, ateEm };
}
