import type { Ciclo, PlanoPago, StatusAssinatura } from '../app-compartilhado';

/** A assinatura como o meio de pagamento a vê, já traduzida para os termos do contrato. */
export interface DadosAssinatura {
  id: string;
  clienteId: string | null;
  /** Conta dona da assinatura (guardada no cadastro dela no meio de pagamento). */
  contaId: string | null;
  plano: PlanoPago;
  ciclo: Ciclo;
  status: StatusAssinatura;
  ateEm: string | null;
}

/** Um aviso do meio de pagamento, já conferido. `assinaturaId` null: tipo de evento que não tratamos. */
export interface EventoCobranca {
  id: string;
  tipo: string;
  /** Quando o meio de pagamento gerou o evento (data ISO). */
  criadoEm: string;
  assinaturaId: string | null;
  clienteId: string | null;
  contaId: string | null;
}

/** O aviso não veio do meio de pagamento (assinatura não confere) ou está corrompido. */
export class ErroAvisoInvalido extends Error {
  constructor() {
    super('aviso de pagamento não confere');
    this.name = 'ErroAvisoInvalido';
  }
}

export interface PedidoCheckoutCobranca {
  clienteId: string;
  contaId: string;
  plano: PlanoPago;
  ciclo: Ciclo;
  urlSucesso: string;
  urlCancelado: string;
}

/** Meio de pagamento (Stripe). A versão em memória faz o pagamento falso do modo local. */
export interface Cobranca {
  criarCliente(conta: { id: string; email: string }): Promise<string>;
  criarCheckout(pedido: PedidoCheckoutCobranca): Promise<{ url: string }>;
  criarPortal(pedido: { clienteId: string; urlRetorno: string }): Promise<{ url: string }>;
  /** Estado real da assinatura. null: não existe mais, ou não é de um dos nossos planos. */
  buscarAssinatura(id: string): Promise<DadosAssinatura | null>;
  /** Cancela no fim do período já pago: o acesso segue até `ateEm`. */
  cancelarNoFimDoPeriodo(id: string): Promise<DadosAssinatura>;
  /**
   * Encerra na hora tudo o que o cliente tem no meio de pagamento: fecha as páginas de pagamento ainda
   * abertas e cancela as assinaturas (sem reembolso automático). Devolve quantas assinaturas cancelou.
   * Usado ao excluir a conta; rodar de novo, depois de pronto, não faz nada.
   */
  encerrarCliente(clienteId: string): Promise<number>;
  /** Confere a assinatura do aviso contra o CORPO CRU recebido e devolve o evento. Lança ErroAvisoInvalido. */
  lerEvento(corpoCru: string, assinatura: string | null): Promise<EventoCobranca>;
}
