import { randomUUID } from 'node:crypto';
import Stripe from 'stripe';
import { PRECOS } from '../app-compartilhado';
import { CICLOS, INTERVALO, NOME_DO_PRODUTO, PLANOS_PAGOS, chavePreco, type ClienteCatalogo, type PrecoStripe, type ProdutoStripe } from './catalogo';
import type { ClienteStripe, ProdutosStripe } from './stripe';

export const PRODUTOS_LOCAIS: ProdutosStripe = { pro: 'prod_local_pro', fluente: 'prod_local_fluente' };

/** Erro como a SDK da Stripe devolve: com o status HTTP em `statusCode`. */
function erroStripe(statusCode: number, mensagem: string): Error {
  return Object.assign(new Error(mensagem), { statusCode });
}

interface ProdutoLocal extends ProdutoStripe {
  name: string;
}

type PrecoLocal = PrecoStripe & { product: string; metadata: Record<string, string> };

export interface OpcoesStripeFalso {
  /** Começa sem produtos nem preços, como uma conta nova da Stripe (para testar o script do catálogo). */
  catalogoVazio?: boolean;
}

interface CheckoutLocal {
  id: string;
  clienteId: string;
  contaId: string;
  precoId: string;
  /** Os metadados que irão para a assinatura (como `subscription_data.metadata` na Stripe). */
  marcas: Record<string, string>;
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
  items: { data: Array<{ current_period_end: number; price: { id: string; product: string; recurring: { interval: 'month' | 'year' } } }> };
};

/**
 * "Stripe" do modo local e dos testes: tudo na memória, sem rede e sem conta. Guarda o catálogo
 * (produtos e preços, já com os 4 preços do contrato), clientes, páginas de pagamento e
 * assinaturas, e gera avisos de webhook assinados com o mesmo esquema da
 * Stripe (a conferência é feita pela SDK real). O pagamento só "entra" quando alguém abre a URL
 * do checkout (`aprovarCheckout`).
 */
export class StripeFalso implements ClienteStripe, ClienteCatalogo {
  readonly segredoWebhook = `whsec_local_${randomUUID().replaceAll('-', '')}`;
  private readonly sdk = new Stripe('sk_test_local_sem_rede'); // só confere e assina avisos; nunca chama a rede
  private readonly clientes = new Map<string, string>(); // chave de idempotência -> id
  private readonly checkouts = new Map<string, CheckoutLocal>();
  private readonly assinaturas = new Map<string, SubLocal>();
  private readonly produtosCatalogo = new Map<string, ProdutoLocal>();
  private readonly precosCatalogo = new Map<string, PrecoLocal>();
  private contador = 0;

  constructor(
    private readonly urlBase: string,
    private readonly agora: () => Date = () => new Date(),
    opcoes: OpcoesStripeFalso = {},
  ) {
    if (opcoes.catalogoVazio) return;
    for (const plano of PLANOS_PAGOS) {
      this.produtosCatalogo.set(PRODUTOS_LOCAIS[plano], { id: PRODUTOS_LOCAIS[plano], active: true, name: NOME_DO_PRODUTO[plano] });
      for (const ciclo of CICLOS) {
        const id = `price_local_${chavePreco(plano, ciclo)}`;
        this.precosCatalogo.set(id, {
          id,
          active: true,
          currency: 'brl',
          unit_amount: PRECOS[plano][ciclo],
          lookup_key: chavePreco(plano, ciclo),
          product: PRODUTOS_LOCAIS[plano],
          recurring: { interval: INTERVALO[ciclo], interval_count: 1 },
          metadata: { plano, ciclo },
        });
      }
    }
  }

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

  readonly products: ClienteCatalogo['products'] = {
    retrieve: async (id) => {
      const produto = this.produtosCatalogo.get(id);
      if (!produto) throw erroStripe(404, `No such product: '${id}'`);
      return structuredClone(produto);
    },
    create: async (params) => {
      const id = params.id ?? this.novoId('prod');
      if (this.produtosCatalogo.has(id)) throw erroStripe(400, `Product already exists: '${id}'`);
      const produto: ProdutoLocal = { id, active: true, name: params.name };
      this.produtosCatalogo.set(id, produto);
      return structuredClone(produto);
    },
    update: async (id, params) => {
      const produto = this.produtosCatalogo.get(id);
      if (!produto) throw erroStripe(404, `No such product: '${id}'`);
      if (params.active !== undefined) produto.active = params.active;
      return structuredClone(produto);
    },
  };

  readonly prices: ClienteStripe['prices'] & ClienteCatalogo['prices'] = {
    list: async (params) => ({
      data: [...this.precosCatalogo.values()]
        .filter((p) => (params.lookup_keys ? p.lookup_key !== null && params.lookup_keys.includes(p.lookup_key) : true))
        .filter((p) => (params.active === undefined ? true : p.active === params.active))
        .filter((p) => (params.product === undefined ? true : p.product === params.product))
        .map((p) => structuredClone(p)),
    }),
    create: async (params) => {
      if (!params.product || !this.produtosCatalogo.has(params.product)) throw erroStripe(400, `No such product: '${params.product}'`);
      if (params.lookup_key) {
        const dono = [...this.precosCatalogo.values()].find((p) => p.lookup_key === params.lookup_key);
        if (dono && !params.transfer_lookup_key) throw erroStripe(400, 'The lookup key provided is already in use by another price.');
        if (dono) dono.lookup_key = null;
      }
      const id = this.novoId('price');
      const preco: PrecoLocal = {
        id,
        active: true,
        currency: params.currency,
        unit_amount: params.unit_amount ?? null,
        lookup_key: params.lookup_key ?? null,
        product: params.product,
        recurring: params.recurring ? { interval: params.recurring.interval, interval_count: params.recurring.interval_count ?? 1 } : null,
        metadata: { ...(params.metadata as Record<string, string> | undefined) },
      };
      this.precosCatalogo.set(id, preco);
      return structuredClone(preco);
    },
  };

  readonly checkout: ClienteStripe['checkout'] = {
    sessions: {
      create: async (params) => {
        // Como na Stripe: a página de pagamento aponta para um preço do catálogo, e preço inexistente ou arquivado é recusado.
        const precoId = params.line_items?.[0]?.price;
        const preco = precoId ? this.precosCatalogo.get(precoId) : undefined;
        if (!preco) throw erroStripe(400, `No such price: '${precoId}'`);
        if (!preco.active) throw erroStripe(400, 'The price specified is inactive.');
        const marcas = Object.fromEntries(Object.entries(params.subscription_data?.metadata ?? params.metadata ?? {}).map(([k, v]) => [k, String(v)]));
        const id = this.novoId('cs');
        this.checkouts.set(id, {
          id,
          clienteId: String(params.customer),
          contaId: String(params.metadata?.conta ?? params.client_reference_id ?? ''),
          precoId: preco.id,
          marcas,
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
      const preco = this.precosCatalogo.get(c.precoId)!;
      const intervalo = preco.recurring?.interval === 'year' ? 'year' : 'month';
      const fim = this.agora();
      if (intervalo === 'year') fim.setUTCFullYear(fim.getUTCFullYear() + 1);
      else fim.setUTCMonth(fim.getUTCMonth() + 1);
      const subId = `sub_local_${c.id}`;
      this.assinaturas.set(subId, {
        id: subId,
        status: 'active',
        customer: c.clienteId,
        metadata: { ...c.marcas },
        cancel_at_period_end: false,
        cancel_at: null,
        canceled_at: null,
        ended_at: null,
        items: {
          data: [
            {
              current_period_end: Math.floor(fim.getTime() / 1000),
              price: { id: preco.id, product: preco.product, recurring: { interval: intervalo } },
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

  /**
   * Simulação para os testes: a pessoa trocou de plano pelo portal. O preço da assinatura muda; os
   * metadados que o checkout gravou ficam como estavam (a Stripe também não os reescreve).
   */
  trocarPrecoNoPortal(subId: string, chave: string): AvisoAssinado {
    const sub = this.achar(subId);
    const preco = [...this.precosCatalogo.values()].find((p) => p.active && p.lookup_key === chave);
    if (!preco) throw erroStripe(404, `No such price: '${chave}'`);
    const item = sub.items.data[0]!;
    item.price = { id: preco.id, product: preco.product, recurring: { interval: preco.recurring?.interval === 'year' ? 'year' : 'month' } };
    return this.assinar('customer.subscription.updated', this.ler(subId));
  }

  /** Simulação para os testes: o preço foi arquivado no Dashboard (a chave continua nele). */
  arquivarPreco(chave: string): void {
    const preco = [...this.precosCatalogo.values()].find((p) => p.lookup_key === chave);
    if (!preco) throw erroStripe(404, `No such price: '${chave}'`);
    preco.active = false;
  }

  /** Id da assinatura criada por um checkout aprovado. */
  assinaturaDoCheckout(id: string): string {
    return `sub_local_${id}`;
  }
}
