/**
 * Contrato entre o app e o servidor do Inglês Desktop (versão 1).
 * Fonte única: o app (src/main/conta/) e o servidor (servidor/) importam daqui.
 * Explicação de cada rota e dos erros: docs/api-servidor.md.
 * Só tipos e constantes puras: nada de Electron, Node ou fetch aqui.
 */
import type { PedidoConversa, RespostaConversa, RespostaCorrecao, RespostaTutor } from './tipos';

export const VERSAO_API = 'v1';

export type Plano = 'gratis' | 'pro' | 'fluente';
export type PlanoPago = Exclude<Plano, 'gratis'>;
export type Ciclo = 'mensal' | 'anual';
export type TipoUso = 'explicar' | 'conversar' | 'corrigir';

/** Situação da assinatura, já traduzida do meio de pagamento. */
export type StatusAssinatura = 'ativa' | 'pendente' | 'cancelada' | 'atrasada';

/** Preços em centavos de real. O site mostra os mesmos valores. */
export const PRECOS: Record<PlanoPago, Record<Ciclo, number>> = {
  pro: { mensal: 1990, anual: 14900 },
  fluente: { mensal: 4990, anual: 39900 },
};

// ---------- Autenticação (login por código enviado ao e-mail) ----------

export interface PedidoCodigo {
  email: string;
}
export interface RespostaCodigo {
  enviado: true;
}

export interface PedidoEntrar {
  email: string;
  codigo: string; // 6 dígitos
}
export interface Sessao {
  tokenAcesso: string;
  tokenRenovacao: string;
  /** Data ISO em que o tokenAcesso vence. O app renova antes disso. */
  expiraEm: string;
}
export interface RespostaEntrar {
  sessao: Sessao;
  conta: Conta;
}

export interface PedidoRenovar {
  tokenRenovacao: string;
}
export interface RespostaRenovar {
  sessao: Sessao;
}

// ---------- Conta e uso ----------

export interface Uso {
  /** Pedidos contados hoje (fuso America/Sao_Paulo) e o limite do dia; null = sem limite diário. */
  hoje: number;
  limiteDia: number | null;
  /** Pedidos contados no mês e o teto de uso justo; null = sem teto mensal. */
  mes: number;
  limiteMes: number | null;
  /** Data ISO em que o contador do dia volta a zero. */
  renovaEm: string;
}

export interface Assinatura {
  plano: PlanoPago;
  ciclo: Ciclo;
  status: StatusAssinatura;
  /** Data ISO da próxima cobrança, ou do fim do acesso se cancelada. */
  ateEm: string | null;
}

export interface Conta {
  email: string;
  plano: Plano;
  uso: Uso;
  assinatura: Assinatura | null;
  /** true no Fluente com cota do modelo avançado sobrando. Informativo: quem escolhe o modelo é o servidor. */
  tutorAvancado: boolean;
}

// ---------- Tutor (o servidor chama a IA; a chave fica só nele) ----------

export interface PedidoExplicar {
  texto: string;
}
export interface PedidoConversar {
  pedido: PedidoConversa;
}
export interface PedidoCorrigir {
  texto: string;
}
/** Toda resposta do tutor traz o uso já atualizado, para o app mostrar sem outra chamada. */
export interface RespostaTutorServidor<T> {
  resposta: T;
  uso: Uso;
}
export type RespostaExplicar = RespostaTutorServidor<RespostaTutor>;
export type RespostaConversar = RespostaTutorServidor<RespostaConversa>;
export type RespostaCorrigir = RespostaTutorServidor<RespostaCorrecao>;

// ---------- Assinatura ----------

export interface PedidoCheckout {
  plano: PlanoPago;
  ciclo: Ciclo;
}
export interface RespostaCheckout {
  /** Página de pagamento; o app abre no navegador da pessoa. */
  url: string;
}
export interface RespostaCancelar {
  assinatura: Assinatura;
}
/** Portal do cliente da Stripe: trocar cartão, ver faturas, mudar de plano. O app abre no navegador. */
export interface RespostaPortal {
  url: string;
}

// ---------- Excluir a conta (LGPD) ----------

/** `DELETE /v1/conta`: a conta e tudo o que o servidor guarda dela foram apagados, e a assinatura foi cancelada na hora. */
export interface RespostaExcluirConta {
  excluida: true;
}

// ---------- Erros ----------

export type CodigoErroServidor =
  | 'entrada_invalida' // 400
  | 'codigo_invalido' // 400: código do e-mail errado ou vencido
  | 'nao_autenticado' // 401: token ausente, inválido ou vencido
  | 'limite_atingido' // 402: limite do plano (detalhe em ErroServidor.limite)
  | 'sem_assinatura' // 404: cancelar sem assinatura ativa
  | 'muitas_tentativas' // 429: proteção contra abuso (ex.: pedir código toda hora)
  | 'erro_ia' // 502: a IA falhou ou respondeu fora do formato
  | 'indisponivel'; // 503

export interface ErroServidor {
  erro: {
    codigo: CodigoErroServidor;
    /** Mensagem em pt-BR que o app pode mostrar como está. */
    mensagem: string;
    limite?: { plano: Plano; tipo: 'dia' | 'mes'; uso: Uso };
  };
}

/** Rotas, todas sob /v1. Corpo e resposta em JSON. Autenticadas: cabeçalho Authorization: Bearer <tokenAcesso>. */
export const ROTAS = {
  pedirCodigo: { metodo: 'POST', caminho: '/v1/auth/codigo', autenticada: false },
  entrar: { metodo: 'POST', caminho: '/v1/auth/entrar', autenticada: false },
  renovar: { metodo: 'POST', caminho: '/v1/auth/renovar', autenticada: false },
  sair: { metodo: 'POST', caminho: '/v1/auth/sair', autenticada: true },
  conta: { metodo: 'GET', caminho: '/v1/conta', autenticada: true },
  explicar: { metodo: 'POST', caminho: '/v1/tutor/explicar', autenticada: true },
  conversar: { metodo: 'POST', caminho: '/v1/tutor/conversar', autenticada: true },
  corrigir: { metodo: 'POST', caminho: '/v1/tutor/corrigir', autenticada: true },
  checkout: { metodo: 'POST', caminho: '/v1/assinatura/checkout', autenticada: true },
  cancelar: { metodo: 'POST', caminho: '/v1/assinatura/cancelar', autenticada: true },
  portal: { metodo: 'POST', caminho: '/v1/assinatura/portal', autenticada: true },
  webhookPagamento: { metodo: 'POST', caminho: '/v1/webhooks/pagamento', autenticada: false },
  excluirConta: { metodo: 'DELETE', caminho: '/v1/conta', autenticada: true },
} as const;
