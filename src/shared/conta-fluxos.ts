// Regras dos fluxos de conta que não dependem de tela: erros do "Entrar", espera e pagamento.
import type { Conta } from './api-servidor';
import type { ErroConta } from './conta';
import { cronometro, dataNumerica } from './conta-textos';
import { LIMITE_DIA_GRATIS, PLANOS_PAGOS, nomeDoPlano } from './planos';

/** Segundos até a pessoa poder pedir outro código. */
export const ESPERA_REENVIO_S = 60;
/** Espera quando o servidor recusa por excesso de tentativas e não diz quanto tempo (sem Retry-After). */
export const ESPERA_BLOQUEIO_PADRAO_S = 60;

export type EtapaEntrar = 'email' | 'codigo';
/** codigo = deixa as casas vermelhas; email = campo de e-mail inválido; bloqueio = botão trava e conta; servidor = problema de rede ou do servidor. */
export type TipoErroEntrar = 'codigo' | 'email' | 'bloqueio' | 'servidor';

export interface ErroEntrar {
  tipo: TipoErroEntrar;
  texto: string;
  /** Só em 'bloqueio': segundos até o botão voltar. */
  esperarSegundos?: number;
}

export const TEXTO_CODIGO_ERRADO = 'Código errado ou vencido. Digite de novo ou peça um código novo.';
export const TEXTO_MUITAS_TENTATIVAS = 'Muitas tentativas. Espere alguns minutos e peça o código de novo.';
export const TEXTO_SEM_SERVIDOR = 'Não deu para falar com o servidor. Confira a internet e tente de novo.';
export const TEXTO_EMAIL_INVALIDO = 'Esse e-mail não parece certo. Confira e tente de novo.';
export const TEXTO_SESSAO_ACABOU = 'Sua sessão acabou. Entre de novo.';

/** Do erro da conta para o que a tela de "Entrar" mostra em cada etapa. */
export function erroDeEntrar(erro: ErroConta, etapa: EtapaEntrar): ErroEntrar {
  switch (erro.codigo) {
    case 'muitas-tentativas':
      return { tipo: 'bloqueio', texto: TEXTO_MUITAS_TENTATIVAS, esperarSegundos: Math.max(1, Math.ceil(erro.esperarSegundos ?? ESPERA_BLOQUEIO_PADRAO_S)) };
    case 'codigo-invalido':
      return { tipo: 'codigo', texto: TEXTO_CODIGO_ERRADO };
    case 'entrada-invalida':
      return etapa === 'email' ? { tipo: 'email', texto: TEXTO_EMAIL_INVALIDO } : { tipo: 'codigo', texto: TEXTO_CODIGO_ERRADO };
    default:
      return { tipo: 'servidor', texto: TEXTO_SEM_SERVIDOR };
  }
}

/** "O botão volta em 1:00." */
export function dicaDoBloqueio(segundos: number): string {
  return `O botão volta em ${cronometro(segundos)}.`;
}

/** "Reenviar código em 0:42"; sem espera, só "Reenviar código". */
export function rotuloDoReenvio(segundos: number): string {
  return segundos > 0 ? `Reenviar código em ${cronometro(segundos)}` : 'Reenviar código';
}

/** Segundos que faltam até `fim` (ms de relógio), nunca negativo. */
export function segundosAte(fim: number, agora: number): number {
  return Math.max(0, Math.ceil((fim - agora) / 1000));
}

// ---------- volta do pagamento ----------

/** Consulta a cada 3 s nos 2 primeiros minutos; depois, de 30 em 30 s enquanto a assinatura estiver pendente. */
export const PAGAMENTO_INTERVALO_MS = 3000;
export const PAGAMENTO_PRAZO_MS = 120_000;
export const PAGAMENTO_INTERVALO_LENTO_MS = 30_000;

export type FasePagamento = 'confirmando' | 'sucesso' | 'demora';

/** O pagamento deu certo quando a assinatura passa a ativa num plano pago. */
export function pagamentoConfirmado(conta: Conta | null): boolean {
  return conta !== null && conta.assinatura?.status === 'ativa' && conta.plano !== 'gratis';
}

export function fasePagamento(conta: Conta | null, decorridoMs: number): FasePagamento {
  if (pagamentoConfirmado(conta)) return 'sucesso';
  return decorridoMs >= PAGAMENTO_PRAZO_MS ? 'demora' : 'confirmando';
}

/**
 * Quanto esperar até a próxima consulta, ou null se não precisa mais consultar.
 * Depois dos 2 minutos só segue consultando se a assinatura está pendente ou o app ainda espera a Stripe avisar.
 */
export function proximaConsulta(fase: FasePagamento, esperandoStripe: boolean): number | null {
  if (fase === 'sucesso') return null;
  if (fase === 'confirmando') return PAGAMENTO_INTERVALO_MS;
  return esperandoStripe ? PAGAMENTO_INTERVALO_LENTO_MS : null;
}

export interface TextoSucesso {
  titulo: string;
  texto: string;
  ganhos: string[];
}

/** Tela de "Você agora é Pro": plano, ciclo, próxima cobrança e o que mudou. */
export function textoDoSucesso(conta: Conta): TextoSucesso {
  const plano = conta.plano;
  const ass = conta.assinatura;
  const ciclo = ass?.ciclo === 'anual' ? 'anual' : 'mensal';
  const data = dataNumerica(ass?.ateEm);
  const texto = data ? `Seu plano ${ciclo} está ativo. A próxima cobrança é em ${data}.` : `Seu plano ${ciclo} está ativo.`;
  if (plano === 'fluente') {
    const dados = PLANOS_PAGOS.fluente;
    return {
      titulo: `Você agora é ${nomeDoPlano(plano)}.`,
      texto,
      ganhos: [`Tutor avançado nos primeiros ${dados.limiteAvancado ?? 0} pedidos do mês`, `Uso justo de ${dados.limiteMes} pedidos por mês`],
    };
  }
  return {
    titulo: `Você agora é ${nomeDoPlano(plano)}.`,
    texto,
    ganhos: [`Uso justo de ${PLANOS_PAGOS.pro.limiteMes} pedidos por mês`, `Sem o limite de ${LIMITE_DIA_GRATIS} pedidos por dia`],
  };
}
