// Tipos da conta que o renderer enxerga (nunca carregam token nem segredo).
// O contrato com o servidor fica em ./api-servidor.ts; aqui está só o que o app mostra e devolve às telas.
import type { Ciclo, Conta, Plano, PlanoPago, Uso } from './api-servidor';

/** Quem atende o tutor agora: a conta no servidor, ninguém (precisa entrar) ou o tutor falso de teste/desenvolvimento. */
export type ModoTutor = 'conta' | 'sem-conta' | 'teste';

export interface EstadoConta {
  modo: ModoTutor;
  logada: boolean;
  email: string | null;
  /** Dados do servidor. null sem login ou enquanto ainda carrega. */
  conta: Conta | null;
  /** A última conversa com o servidor falhou: os números da tela podem estar velhos. */
  desatualizada: boolean;
  /** false = sem cofre de senhas neste sistema: o login vale só até fechar o app. */
  sessaoGuardada: boolean;
  /** true depois de abrir a página de pagamento, até o plano mudar (ou passar um tempo). */
  aguardandoPagamento: boolean;
  /** true quando a sessão caiu sozinha (o servidor recusou a renovação). Sair e excluir a conta não contam. Volta a false ao entrar. */
  sessaoAcabou: boolean;
}

export type CodigoErroConta =
  | 'entrada-invalida'
  | 'codigo-invalido'
  | 'muitas-tentativas'
  | 'sem-assinatura'
  | 'nao-logada'
  | 'rede'
  | 'timeout'
  | 'indisponivel'
  | 'url-invalida'
  | 'desconhecido';

export interface ErroConta {
  codigo: CodigoErroConta;
  /** Texto amigável em pt-BR, pronto para a tela. */
  mensagem: string;
  tentarDeNovo: boolean;
  /** Só em 'muitas-tentativas': segundos até poder tentar de novo (Retry-After do servidor). */
  esperarSegundos?: number | undefined;
}

/** Resposta de uma ação da conta: `{ ok: true, ...dados }` ou `{ ok: false, erro }`. */
export type ResultadoConta<T extends object = object> = ({ ok: true } & T) | { ok: false; erro: ErroConta };

/** Detalhe do limite estourado, como o servidor manda. */
export interface LimiteAtingido {
  plano: Plano;
  tipo: 'dia' | 'mes';
  uso: Uso;
}

export type { Ciclo, Conta, Plano, PlanoPago, Uso };
