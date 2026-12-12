import type Stripe from 'stripe';
import { type Ciclo, type PlanoPago, type StatusAssinatura } from '../app-compartilhado';
import { COMO_CORRIGIR_CATALOGO, ErroCatalogo, chavePreco, divergenciasDoPreco, type PrecoStripe } from './catalogo';
import {
  type Cobranca,
  type DadosAssinatura,
  ErroAvisoInvalido,
  type EventoCobranca,
  type PedidoCheckoutCobranca,
} from './interface';

/** O pedaço da SDK da Stripe que usamos. A SDK real cabe aqui; o modo local usa um falso (stripe-falso.ts). */
export interface ClienteStripe {
  customers: {
    create(params: Stripe.CustomerCreateParams, opcoes?: Stripe.RequestOptions): Promise<{ id: string }>;
  };
  checkout: {
    sessions: {
      create(params: Stripe.Checkout.SessionCreateParams, opcoes?: Stripe.RequestOptions): Promise<{ url: string | null }>;
      list(params: Stripe.Checkout.SessionListParams): Promise<{ data: Array<{ id: string }> }>;
      expire(id: string): Promise<unknown>;
    };
  };
  billingPortal: {
    sessions: { create(params: Stripe.BillingPortal.SessionCreateParams): Promise<{ url: string }> };
  };
  prices: {
    list(params: Stripe.PriceListParams): Promise<{ data: PrecoStripe[] }>;
  };
  subscriptions: {
    retrieve(id: string): Promise<Stripe.Subscription>;
    update(id: string, params: Stripe.SubscriptionUpdateParams): Promise<Stripe.Subscription>;
    list(params: Stripe.SubscriptionListParams): Promise<{ data: Array<{ id: string; status: string }> }>;
    /** Cancela na hora (sem reembolso nem fatura final). */
    cancel(id: string): Promise<unknown>;
  };
  webhooks: {
    constructEventAsync(corpo: string, cabecalho: string, segredo: string): Promise<Stripe.Event>;
  };
}

export interface ProdutosStripe {
  pro: string;
  fluente: string;
}

export interface OpcoesCobrancaStripe {
  produtos: ProdutosStripe;
  segredoWebhook: string;
}

/**
 * Status da Stripe -> status do contrato. Uma assinatura ativa marcada para cancelar no fim do
 * período vira `cancelada`: o acesso segue até `ateEm` (ver temAcesso em planos.ts).
 */
export function mapearStatus(status: string, cancelamentoAgendado: boolean): StatusAssinatura {
  switch (status) {
    case 'active':
    case 'trialing':
      return cancelamentoAgendado ? 'cancelada' : 'ativa';
    case 'past_due':
    case 'unpaid':
      return 'atrasada';
    case 'canceled':
    case 'incomplete_expired':
      return 'cancelada';
    default: // incomplete, paused e o que vier de novo: sem acesso até o pagamento entrar
      return 'pendente';
  }
}

function statusHttp(erro: unknown): number | undefined {
  return (erro as { statusCode?: number } | null)?.statusCode;
}

function iso(segundos: number | null | undefined): string | null {
  return typeof segundos === 'number' ? new Date(segundos * 1000).toISOString() : null;
}

function idDe(valor: string | { id: string } | null | undefined): string | null {
  if (!valor) return null;
  return typeof valor === 'string' ? valor : valor.id;
}

/**
 * Lê uma assinatura da Stripe e devolve o que o contrato precisa. O plano sai do produto cobrado
 * (assim uma troca de plano feita no portal também vale); se o produto não for conhecido, usa o que
 * o checkout gravou nos metadados. Assinatura de outro produto: null.
 */
export function assinaturaDoStripe(sub: Stripe.Subscription, produtos: ProdutosStripe): DadosAssinatura | null {
  const item = sub.items?.data?.[0];
  const produto = idDe(item?.price?.product as string | { id: string } | null | undefined);
  let plano: PlanoPago | null = produto === produtos.pro ? 'pro' : produto === produtos.fluente ? 'fluente' : null;
  if (!plano) {
    const marcado = sub.metadata?.plano;
    plano = marcado === 'pro' || marcado === 'fluente' ? marcado : null;
  }
  if (!plano) return null;

  const intervalo = item?.price?.recurring?.interval;
  const marcadoCiclo = sub.metadata?.ciclo;
  const ciclo: Ciclo =
    intervalo === 'year' ? 'anual' : intervalo === 'month' ? 'mensal' : marcadoCiclo === 'anual' ? 'anual' : 'mensal';

  const cancelamentoAgendado = sub.cancel_at_period_end === true || (typeof sub.cancel_at === 'number' && sub.status !== 'canceled');
  const status = mapearStatus(sub.status, cancelamentoAgendado);

  let ateEm: string | null;
  if (sub.status === 'canceled') ateEm = iso(sub.ended_at ?? sub.canceled_at);
  else if (cancelamentoAgendado) ateEm = iso(sub.cancel_at ?? item?.current_period_end);
  else ateEm = iso(item?.current_period_end);

  return {
    id: sub.id,
    clienteId: idDe(sub.customer as string | { id: string } | null),
    contaId: sub.metadata?.conta || null,
    plano,
    ciclo,
    status,
    ateEm,
  };
}

/** Os eventos da Stripe que tratamos, e onde está a assinatura em cada um. */
export function eventoDoStripe(event: Stripe.Event): EventoCobranca {
  const base = { id: event.id, tipo: event.type, criadoEm: new Date(event.created * 1000).toISOString() };
  const vazio: EventoCobranca = { ...base, assinaturaId: null, clienteId: null, contaId: null };
  const objeto = event.data.object as unknown as Record<string, unknown>;

  switch (event.type) {
    case 'checkout.session.completed': {
      const s = objeto as unknown as Stripe.Checkout.Session;
      if (s.mode !== 'subscription') return vazio;
      return {
        ...base,
        assinaturaId: idDe(s.subscription as string | { id: string } | null),
        clienteId: idDe(s.customer as string | { id: string } | null),
        contaId: s.client_reference_id || s.metadata?.conta || null,
      };
    }
    case 'customer.subscription.created':
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted': {
      const s = objeto as unknown as Stripe.Subscription;
      return {
        ...base,
        assinaturaId: s.id,
        clienteId: idDe(s.customer as string | { id: string } | null),
        contaId: s.metadata?.conta || null,
      };
    }
    case 'invoice.payment_failed': {
      const f = objeto as unknown as Stripe.Invoice;
      const detalhes = f.parent?.subscription_details;
      return {
        ...base,
        assinaturaId: idDe(detalhes?.subscription as string | { id: string } | null | undefined),
        clienteId: idDe(f.customer as string | { id: string } | null),
        contaId: detalhes?.metadata?.conta || null,
      };
    }
    default:
      return vazio;
  }
}

export class CobrancaStripe implements Cobranca {
  constructor(
    private readonly stripe: ClienteStripe,
    private readonly opcoes: OpcoesCobrancaStripe,
  ) {}

  async criarCliente(conta: { id: string; email: string }): Promise<string> {
    // A chave de idempotência evita dois clientes para a mesma conta se dois pedidos chegarem juntos.
    const cliente = await this.stripe.customers.create(
      { email: conta.email, metadata: { conta: conta.id } },
      { idempotencyKey: `ingles-cliente-${conta.id}` },
    );
    return cliente.id;
  }

  /**
   * O preço do catálogo da Stripe para este plano e ciclo, achado pela `lookup_key` (`pro_mensal`...).
   * Preço faltando, ou com valor, moeda, intervalo ou produto diferentes de PRECOS, é erro nosso de
   * configuração: melhor não abrir o checkout do que cobrar um valor que não é o do contrato.
   */
  private async precoDoCatalogo(plano: PlanoPago, ciclo: Ciclo): Promise<PrecoStripe> {
    const chave = chavePreco(plano, ciclo);
    const achados = await this.stripe.prices.list({ lookup_keys: [chave], active: true });
    const preco = achados.data.find((p) => p.lookup_key === chave);
    if (!preco) throw new ErroCatalogo(`o preço ${chave} não está no catálogo da Stripe: ${COMO_CORRIGIR_CATALOGO}`);
    const problemas = divergenciasDoPreco(preco, { plano, ciclo, produtoId: this.opcoes.produtos[plano] });
    if (problemas.length > 0) {
      throw new ErroCatalogo(`o preço ${chave} (${preco.id}) está diferente do contrato: ${problemas.join('; ')}. Corrija: ${COMO_CORRIGIR_CATALOGO}`);
    }
    return preco;
  }

  async criarCheckout(p: PedidoCheckoutCobranca): Promise<{ url: string }> {
    const marcas = { conta: p.contaId, plano: p.plano, ciclo: p.ciclo };
    const preco = await this.precoDoCatalogo(p.plano, p.ciclo);
    const sessao = await this.stripe.checkout.sessions.create({
      mode: 'subscription',
      customer: p.clienteId,
      client_reference_id: p.contaId,
      locale: 'pt-BR',
      line_items: [{ price: preco.id, quantity: 1 }],
      metadata: marcas,
      subscription_data: { metadata: marcas },
      success_url: p.urlSucesso,
      cancel_url: p.urlCancelado,
    });
    if (!sessao.url) throw new Error('a Stripe não devolveu a página de pagamento');
    return { url: sessao.url };
  }

  async criarPortal(p: { clienteId: string; urlRetorno: string }): Promise<{ url: string }> {
    const sessao = await this.stripe.billingPortal.sessions.create({
      customer: p.clienteId,
      return_url: p.urlRetorno,
      locale: 'pt-BR',
    });
    return { url: sessao.url };
  }

  async buscarAssinatura(id: string): Promise<DadosAssinatura | null> {
    try {
      return assinaturaDoStripe(await this.stripe.subscriptions.retrieve(id), this.opcoes.produtos);
    } catch (erro) {
      if (statusHttp(erro) === 404) return null;
      throw erro;
    }
  }

  async cancelarNoFimDoPeriodo(id: string): Promise<DadosAssinatura> {
    const sub = await this.stripe.subscriptions.update(id, { cancel_at_period_end: true });
    const dados = assinaturaDoStripe(sub, this.opcoes.produtos);
    if (!dados) throw new Error('assinatura fora dos nossos planos');
    return dados;
  }

  async encerrarCliente(clienteId: string): Promise<number> {
    // Primeiro as páginas de pagamento abertas: se uma for paga no meio do caminho, a assinatura
    // nasce antes da listagem abaixo e é cancelada junto.
    const abertas = await this.stripe.checkout.sessions.list({ customer: clienteId, status: 'open', limit: 100 });
    for (const sessao of abertas.data) {
      try {
        await this.stripe.checkout.sessions.expire(sessao.id);
      } catch (erro) {
        if (statusHttp(erro) !== 400) throw erro; // 400: já foi paga ou já venceu, nada a fechar
      }
    }
    // Sem `status`, a Stripe lista as que ainda não foram canceladas.
    const assinaturas = await this.stripe.subscriptions.list({ customer: clienteId, limit: 100 });
    let canceladas = 0;
    for (const sub of assinaturas.data) {
      if (sub.status === 'canceled' || sub.status === 'incomplete_expired') continue;
      try {
        await this.stripe.subscriptions.cancel(sub.id);
        canceladas += 1;
      } catch (erro) {
        if (statusHttp(erro) !== 404) throw erro; // 404: já sumiu
      }
    }
    return canceladas;
  }

  async lerEvento(corpoCru: string, assinatura: string | null): Promise<EventoCobranca> {
    if (!assinatura) throw new ErroAvisoInvalido();
    try {
      const evento = await this.stripe.webhooks.constructEventAsync(corpoCru, assinatura, this.opcoes.segredoWebhook);
      return eventoDoStripe(evento);
    } catch {
      throw new ErroAvisoInvalido();
    }
  }
}
