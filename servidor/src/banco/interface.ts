import type { Ciclo, PlanoPago, StatusAssinatura } from '../app-compartilhado';

/**
 * O que o servidor guarda (LGPD): e-mail, plano, assinatura e contadores de uso.
 * Nunca o texto que a pessoa mandou ao tutor, nem a resposta dele.
 */
export interface RegistroConta {
  /** Mesmo id do usuário no Supabase Auth. */
  id: string;
  email: string;
  /** Cliente no meio de pagamento (Stripe), criado no primeiro checkout. */
  clienteCobrancaId: string | null;
}

export interface RegistroAssinatura {
  /** Id da assinatura no meio de pagamento (sub_...). */
  id: string;
  contaId: string;
  plano: PlanoPago;
  ciclo: Ciclo;
  status: StatusAssinatura;
  /** Fim do período atual (próxima cobrança) ou, se cancelada, do acesso pago. */
  ateEm: string | null;
  /** Data ISO da primeira falha de pagamento da fase atual de atraso; null quando não está atrasada. */
  atrasadaDesde: string | null;
  atualizadaEm: string;
}

export interface LimitesDeUso {
  limiteDia: number | null;
  limiteMes: number | null;
}

export interface UsoRegistrado {
  /** false: estourou um limite e nada foi contado. */
  permitido: boolean;
  bloqueio: 'dia' | 'mes' | null;
  /** Contadores depois do pedido (ou os atuais, se ele foi barrado). */
  hoje: number;
  mes: number;
}

export interface TentativaCodigo {
  permitido: boolean;
  motivo: 'minuto' | 'hora' | null;
  /** Segundos até poder pedir de novo, quando barrado. */
  esperarSegundos: number;
}

export interface LimitesCodigo {
  porMinuto: number;
  porHora: number;
}

/** Limite de tentativas erradas: `maximo` falhas dentro da janela bloqueiam a chave por `bloqueioSegundos`. */
export interface LimiteFalhas {
  maximo: number;
  janelaSegundos: number;
  bloqueioSegundos: number;
}

/** Armazenamento do servidor. A versão em memória serve ao modo local e aos testes; a real usa o Supabase. */
export interface Banco {
  /** Cria a conta no plano Grátis se ainda não existe (primeiro login) e devolve o registro. */
  garantirConta(id: string, email: string): Promise<RegistroConta>;
  buscarConta(id: string): Promise<RegistroConta | null>;
  buscarContaPorCliente(clienteCobrancaId: string): Promise<RegistroConta | null>;
  definirClienteCobranca(contaId: string, clienteCobrancaId: string): Promise<void>;
  /** Apaga a conta e tudo o que guarda dela (assinaturas e contadores). Sem conta com esse id: não faz nada. */
  excluirConta(id: string): Promise<void>;

  listarAssinaturas(contaId: string): Promise<RegistroAssinatura[]>;
  buscarAssinatura(id: string): Promise<RegistroAssinatura | null>;
  salvarAssinatura(assinatura: RegistroAssinatura): Promise<void>;

  /**
   * Conta um pedido de forma atômica: confere os limites e só então soma, tudo sem brecha entre
   * dois pedidos ao mesmo tempo. `dia` é AAAA-MM-DD no fuso de São Paulo.
   */
  registrarPedido(contaId: string, dia: string, limites: LimitesDeUso): Promise<UsoRegistrado>;
  /** Desfaz a contagem de um pedido que falhou por erro da IA. */
  devolverPedido(contaId: string, dia: string): Promise<void>;
  lerUso(contaId: string, dia: string): Promise<{ hoje: number; mes: number }>;

  /**
   * Conta um pedido de código de login contra todas as chaves (e-mail e IP, já em hash) de uma vez:
   * se qualquer uma estoura o limite, nada é contado.
   */
  registrarTentativaCodigo(chaves: string[], agora: Date, limites: LimitesCodigo): Promise<TentativaCodigo>;

  /** Segundos que faltam para a chave (já em hash) sair do bloqueio por tentativas erradas; 0 = livre. */
  esperaDoBloqueio(chave: string, agora: Date): Promise<number>;
  /**
   * Conta uma tentativa errada para a chave. Ao chegar ao máximo dentro da janela, bloqueia.
   * Devolve os segundos de bloqueio (0 = ainda livre). Chave já bloqueada: não conta e devolve o que falta.
   */
  registrarFalha(chave: string, agora: Date, limite: LimiteFalhas): Promise<number>;
  /** A pessoa acertou: esquece as falhas da chave. */
  limparFalhas(chave: string): Promise<void>;

  /** true se o evento de pagamento é novo; false se já foi recebido (idempotência do webhook). */
  registrarEvento(id: string): Promise<boolean>;
  /** Esquece o evento, para a Stripe poder reenviar depois de uma falha nossa. */
  esquecerEvento(id: string): Promise<void>;
}
