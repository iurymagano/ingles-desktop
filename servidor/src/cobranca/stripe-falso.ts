import { randomUUID } from 'node:crypto';
import Stripe from 'stripe';
import type { Ciclo, PlanoPago } from '../app-compartilhado';
import type { ClienteStripe, ProdutosStripe } from './stripe';

export const PRODUTOS_LOCAIS: ProdutosStripe = { pro: 'prod_local_pro', fluente: 'prod_local_fluente' };

interface CheckoutLocal {
  id: string;
  clienteId: string;
  contaId: string;
  plano: PlanoPago;
  ciclo: Ciclo;
  urlSucesso: string;
  aprovado: boolean;
  /** Fechada antes de ser paga (a pessoa excluiu a conta no meio do pagamento). */
  expirado: boolean;
}

/** Um aviso pronto para entregar ao webhook, assinado como a Stripe assina. */
export interface AvisoAssinado {
  corpo: string;
  cabecalho: string;
}

type SubLocal = Pick<Stripe.Subscription, 'id' | 'status' | 'customer' | 'metadata' | 'cancel_at_period_end'> & {
  cancel_at: number | null;
  canceled_at: number | null;
  ended_at: number | null;
  items: { data: Array<{ current_period_end: number; price: { product: string; recurring: { interval: 'month' | 'year' } } }> };
};

/**
 * "Stripe" do modo local e dos testes: tudo na memória, sem rede e sem conta. Guarda clientes,
 * páginas de pagamento e assinaturas, e gera avisos de webhook assinados com o mesmo esquema da
 * Stripe (a conferência é feita pela SDK real). O pagamento só "entra" quando alguém abre a URL
 * do checkout (`aprovarCheckout`).
 */
export class StripeFalso implements ClienteStripe {
  readonly segredoWebhook = `whsec_local_${randomUUID().replaceAll('-', '')}`;
  private readonly sdk = new Stripe('sk_test_local_sem_rede'); // só confere e assina avisos; nunca chama a rede
  private readonly clientes = new Map<string, string>(); // chave de idempotência -> id
  private readonly checkouts = new Map<string, CheckoutLocal>();
  private readonly assinaturas = new Map<string, SubLocal>();
  private contador = 0;

  constructor(
    private readonly urlBase: string,
    private readonly agora: () => Date = () => new Date(),
  ) {}

  private novoId(prefixo: string): string {
    this.contador += 1;
    return `${prefixo}_local_${this.contador}`;
  }

  readonly customers: ClienteStripe['customers'] = {
    create: async (_params, opcoes) => {
      const chave = opcoes?.idempotencyKey;
      const existente = chave ? this.clientes.get(chave) : undefined;
      if (existente) return { id: existente };
      const id = this.novoId('cus');
      if (chave) this.clientes.set(chave, id);
      return { id };
    },
  };

  readonly checkout: ClienteStripe['checkout'] = {
    sessions: {
      create: async (params) => {
        const item = params.line_items?.[0]?.price_data;
        const marcas = params.metadata ?? {};
        const plano: PlanoPago = item?.product === PRODUTOS_LOCAIS.fluente ? 'fluente' : 'pro';
        const id = this.novoId('cs');
        this.checkouts.set(id, {
          id,
          clienteId: String(params.customer),
          contaId: String(marcas.conta ?? params.client_reference_id ?? ''),
          plano,
          ciclo: item?.recurring?.interval === 'year' ? 'anual' : 'mensal',
          urlSucesso: params.success_url ?? '',
          aprovado: false,
          expirado: false,
        });
        return { url: `${this.urlBase}/local/pagar/${id}` };
      },
      list: async (params) => ({
        data: [...this.checkouts.values()]
          .filter((c) => c.clienteId === params.customer && (params.status !== 'open' || (!c.aprovado && !c.expirado)))
          .map((c) => ({ id: c.id })),
      }),
      expire: async (id) => {
        const c = this.checkouts.get(id);
        if (!c) throw Object.assign(new Error('No such checkout session'), { statusCode: 404 });
        if (c.aprovado || c.expirado) throw Object.assign(new Error('Only open sessions can be expired'), { statusCode: 400 });
        c.expirado = true;
        return { id };
      },
    },
  };

  readonly billingPortal: ClienteStripe['billingPortal'] = {
    sessions: { create: async () => ({ url: `${this.urlBase}/retorno/portal` }) },
  };

  readonly subscriptions: ClienteStripe['subscriptions'] = {
    retrieve: async (id) => this.ler(id),
    update: async (id, params) => {
      const sub = this.achar(id);
      if (params.cancel_at_period_end !== undefined) sub.cancel_at_period_end = params.cancel_at_period_end;
      return this.ler(id);
    },
    list: async (params) => ({
      data: [...this.assinaturas.values()]
        .filter((s) => s.customer === params.customer && s.status !== 'canceled')
        .map((s) => ({ id: s.id, status: s.status })),
    }),
    cancel: async (id) => {
      const sub = this.achar(id);
      sub.status = 'canceled';
      sub.canceled_at = this.segundos();
      sub.ended_at = this.segundos();
      return this.ler(id);
    },
  };

  readonly webhooks = this.sdk.webhooks;

  private achar(id: string): SubLocal {
    const sub = this.assinaturas.get(id);
    if (!sub) throw Object.assign(new Error('No such subscription'), { statusCode: 404 });
    return sub;
  }

  private ler(id: string): Stripe.Subscription {
    return structuredClone(this.achar(id)) as unknown as Stripe.Subscription;
  }

  private segundos(): number {
    return Math.floor(this.agora().getTime() / 1000);
  }

  /** Assina um evento com o segredo local. O carimbo de tempo da assinatura é o relógio real (a Stripe confere com ele). */
  assinar(tipo: string, objeto: unknown): AvisoAssinado {
    const corpo = JSON.stringify({
      id: this.novoId('evt'),
      object: 'event',
      type: tipo,
      created: this.segundos(),
      data: { object: objeto },
    });
    const cabecalho = this.sdk.webhooks.generateTestHeaderString({ payload: corpo, secret: this.segredoWebhook });
    return { corpo, cabecalho };
  }

  /** O cliente pagou: cria a assinatura e devolve o aviso `checkout.session.completed`. null: checkout desconhecido. */
  aprovarCheckout(id: string): (AvisoAssinado & { urlSucesso: string }) | null {
    const c = this.checkouts.get(id);
    if (!c || c.expirado) return null;
    if (!c.aprovado) {
      c.aprovado = true;
      const fim = this.agora();
      if (c.ciclo === 'anual') fim.setUTCFullYear(fim.getUTCFullYear() + 1);
      else fim.setUTCMonth(fim.getUTCMonth() + 1);
      const subId = `sub_local_${c.id}`;
      this.assinaturas.set(subId, {
        id: subId,
        status: 'active',
        customer: c.clienteId,
        metadata: { conta: c.contaId, plano: c.plano, ciclo: c.ciclo },
        cancel_at_period_end: false,
        cancel_at: null,
        canceled_at: null,
        ended_at: null,
        items: {
          data: [
            {
              current_period_end: Math.floor(fim.getTime() / 1000),
              price: { product: PRODUTOS_LOCAIS[c.plano], recurring: { interval: c.ciclo === 'anual' ? 'year' : 'month' } },
            },
          ],
        },
      });
    }
    const aviso = this.assinar('checkout.session.completed', {
      id: c.id,
      object: 'checkout.session',
      mode: 'subscription',
      subscription: `sub_local_${c.id}`,
      customer: c.clienteId,
      client_reference_id: c.contaId,
      metadata: { conta: c.contaId },
    });
    return { ...aviso, urlSucesso: c.urlSucesso };
  }

  /** Simulação para os testes: a cobrança do ciclo foi recusada. */
  falharPagamento(subId: string): AvisoAssinado {
    const sub = this.achar(subId);
    sub.status = 'past_due';
    return this.assinar('invoice.payment_failed', {
      id: this.novoId('in'),
      object: 'invoice',
      customer: sub.customer,
      parent: { type: 'subscription_details', subscription_details: { subscription: subId, metadata: sub.metadata } },
    });
  }

  /** Simulação para os testes: o pagamento voltou a passar. */
  recuperarPagamento(subId: string): AvisoAssinado {
    this.achar(subId).status = 'active';
    return this.assinar('customer.subscription.updated', this.ler(subId));
  }

  /** Simulação para os testes: a assinatura terminou (cancelada de vez, ou fim do período cancelado). */
  encerrar(subId: string): AvisoAssinado {
    const sub = this.achar(subId);
    sub.status = 'canceled';
    sub.ended_at = this.segundos();
    sub.canceled_at = this.segundos();
    return this.assinar('customer.subscription.deleted', this.ler(subId));
  }

  /** Id da assinatura criada por um checkout aprovado. */
  assinaturaDoCheckout(id: string): string {
    return `sub_local_${id}`;
  }
}
