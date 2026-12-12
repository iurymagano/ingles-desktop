import type { CodigoErroServidor, ErroServidor, Plano } from './app-compartilhado';
import { LIMITES, NOME_DO_PLANO } from './planos';

type Limite = NonNullable<ErroServidor['erro']['limite']>;

const STATUS: Record<CodigoErroServidor, 400 | 401 | 402 | 404 | 429 | 502 | 503> = {
  entrada_invalida: 400,
  codigo_invalido: 400,
  nao_autenticado: 401,
  limite_atingido: 402,
  sem_assinatura: 404,
  muitas_tentativas: 429,
  erro_ia: 502,
  indisponivel: 503,
};

/** Erro que vira resposta HTTP no formato ErroServidor, com mensagem em pt-BR pronta para a tela. */
export class ErroApi extends Error {
  readonly codigo: CodigoErroServidor;
  readonly status: 400 | 401 | 402 | 404 | 429 | 502 | 503;
  readonly limite?: Limite;
  /** Segundos até valer a pena tentar de novo (cabeçalho Retry-After), quando se sabe. */
  readonly esperarSegundos?: number;

  constructor(codigo: CodigoErroServidor, mensagem: string, extra: { limite?: Limite; esperarSegundos?: number } = {}) {
    super(mensagem);
    this.name = 'ErroApi';
    this.codigo = codigo;
    this.status = STATUS[codigo];
    if (extra.limite) this.limite = extra.limite;
    // Toda resposta 429 leva Retry-After; sem um prazo exato, vale o mínimo de um minuto.
    const espera = extra.esperarSegundos ?? (codigo === 'muitas_tentativas' ? 60 : undefined);
    if (espera !== undefined) this.esperarSegundos = Math.max(1, Math.ceil(espera));
  }

  corpo(): ErroServidor {
    return {
      erro: { codigo: this.codigo, mensagem: this.message, ...(this.limite ? { limite: this.limite } : {}) },
    };
  }
}

export const MENSAGENS = {
  emailInvalido: 'Digite um e-mail válido.',
  codigoInvalido: 'Esse código está errado ou venceu. Peça um novo código e tente de novo.',
  naoAutenticado: 'Sua sessão venceu. Entre de novo.',
  pedidoInvalido: 'Não entendi o pedido. Atualize o app e tente de novo.',
  corpoGrande: 'O corpo do aviso é grande demais.',
  indisponivel: 'O servidor está com problema agora. Tente de novo em instantes.',
  tutorIndisponivel: 'O tutor está indisponível no momento. Tente de novo mais tarde.',
  semAssinatura: 'Você não tem uma assinatura ativa para cancelar.',
  semCliente: 'Você ainda não assinou nenhum plano.',
  jaTemAssinatura: 'Você já tem uma assinatura. Para trocar de plano ou renovar, abra Gerenciar assinatura.',
  planoInvalido: 'Escolha o plano (Pro ou Fluente) e o ciclo (mensal ou anual).',
  avisoInvalido: 'Aviso de pagamento não confere.',
  rotaInexistente: 'Endereço não encontrado.',
  muitosCodigosMinuto: 'Você pediu um código agora há pouco. Espere um minuto e tente de novo.',
  muitosCodigosErrados: 'Você errou o código vezes demais. Espere alguns minutos e peça um código novo.',
  muitosCodigosErradosHora: 'Houve códigos errados demais por aqui. Tente de novo daqui a cerca de uma hora.',
  muitasRenovacoesInvalidas: 'Muitas tentativas com sessão inválida. Tente de novo daqui a alguns minutos.',
  muitosCodigosHora: 'Você pediu códigos demais. Tente de novo daqui a uma hora.',
} as const;

export function mensagemLimite(tipo: 'dia' | 'mes', plano: Plano): string {
  if (tipo === 'dia') {
    return `Você usou os ${LIMITES[plano].limiteDia} pedidos grátis de hoje. Volte amanhã ou assine para continuar.`;
  }
  return `Você chegou ao limite de uso do mês no plano ${NOME_DO_PLANO[plano]}. O contador volta no dia 1.`;
}
