import Stripe from 'stripe';
import { describe, expect, it } from 'vitest';
import { PRECOS } from '../src/app-compartilhado';
import { ErroCatalogo, type PrecoStripe } from '../src/cobranca/catalogo';
import { ErroAvisoInvalido } from '../src/cobranca/interface';
import { CobrancaStripe, assinaturaDoStripe, eventoDoStripe, mapearStatus, type ClienteStripe } from '../src/cobranca/stripe';

const PRODUTOS = { pro: 'prod_pro', fluente: 'prod_fluente' };
const SEGREDO = 'whsec_segredo_de_teste';
const stripe = new Stripe('sk_test_nao_e_chave_real');

function sub(extra: Record<string, unknown> = {}): Stripe.Subscription {
  return {
    id: 'sub_1',
    object: 'subscription',
    status: 'active',
    customer: 'cus_1',
    metadata: { conta: 'conta_1', plano: 'pro', ciclo: 'mensal' },
    cancel_at_period_end: false,
    cancel_at: null,
    canceled_at: null,
    ended_at: null,
    items: { data: [{ current_period_end: 1_800_000_000, price: { product: 'prod_pro', recurring: { interval: 'month' } } }] },
    ...extra,
  } as unknown as Stripe.Subscription;
}

describe('status da Stripe -> status do contrato', () => {
  it.each([
    ['active', false, 'ativa'],
    ['trialing', false, 'ativa'],
    ['active', true, 'cancelada'],
    ['trialing', true, 'cancelada'],
    ['past_due', false, 'atrasada'],
    ['unpaid', false, 'atrasada'],
    ['canceled', false, 'cancelada'],
    ['incomplete_expired', false, 'cancelada'],
    ['incomplete', false, 'pendente'],
    ['paused', false, 'pendente'],
    ['um_status_novo', false, 'pendente'],
  ])('%s (cancelamento agendado: %s) -> %s', (status, agendado, esperado) => {
    expect(mapearStatus(status, agendado)).toBe(esperado);
  });
});

describe('assinatura da Stripe -> dados do contrato', () => {
  it('ativa: plano pelo produto, ciclo pelo intervalo, ateEm no fim do período', () => {
    expect(assinaturaDoStripe(sub(), PRODUTOS)).toEqual({
      id: 'sub_1',
      clienteId: 'cus_1',
      contaId: 'conta_1',
      plano: 'pro',
      ciclo: 'mensal',
      status: 'ativa',
      ateEm: new Date(1_800_000_000 * 1000).toISOString(),
    });
  });

  it('o plano vem do produto cobrado (troca de plano pelo portal vale), com os metadados como reserva', () => {
    const trocada = sub({ items: { data: [{ current_period_end: 1_800_000_000, price: { product: 'prod_fluente', recurring: { interval: 'year' } } }] } });
    expect(assinaturaDoStripe(trocada, PRODUTOS)).toMatchObject({ plano: 'fluente', ciclo: 'anual' });
    const produtoDesconhecido = sub({ items: { data: [{ current_period_end: 1, price: { product: 'prod_novo', recurring: { interval: 'month' } } }] }, metadata: { plano: 'fluente' } });
    expect(assinaturaDoStripe(produtoDesconhecido, PRODUTOS)?.plano).toBe('fluente');
  });

  it('produto de outro projeto e sem metadados: ignorada (null)', () => {
    const alheia = sub({ items: { data: [{ current_period_end: 1, price: { product: 'prod_alheio', recurring: { interval: 'month' } } }] }, metadata: {} });
    expect(assinaturaDoStripe(alheia, PRODUTOS)).toBeNull();
  });

  it('cancelamento agendado: cancelada, com ateEm no fim do período (acesso segue até lá)', () => {
    expect(assinaturaDoStripe(sub({ cancel_at_period_end: true }), PRODUTOS)).toMatchObject({
      status: 'cancelada',
      ateEm: new Date(1_800_000_000 * 1000).toISOString(),
    });
    expect(assinaturaDoStripe(sub({ cancel_at: 1_790_000_000 }), PRODUTOS)).toMatchObject({
      status: 'cancelada',
      ateEm: new Date(1_790_000_000 * 1000).toISOString(),
    });
  });

  it('encerrada: cancelada, com ateEm na data em que terminou', () => {
    expect(assinaturaDoStripe(sub({ status: 'canceled', ended_at: 1_700_000_000, canceled_at: 1_699_000_000 }), PRODUTOS)).toMatchObject({
      status: 'cancelada',
      ateEm: new Date(1_700_000_000 * 1000).toISOString(),
    });
  });

  it('atrasada (past_due e unpaid)', () => {
    expect(assinaturaDoStripe(sub({ status: 'past_due' }), PRODUTOS)?.status).toBe('atrasada');
    expect(assinaturaDoStripe(sub({ status: 'unpaid' }), PRODUTOS)?.status).toBe('atrasada');
  });

  it('cliente pode vir como objeto expandido', () => {
    expect(assinaturaDoStripe(sub({ customer: { id: 'cus_9' } }), PRODUTOS)?.clienteId).toBe('cus_9');
  });
});

describe('avisos da Stripe -> evento do contrato', () => {
  const evento = (type: string, object: unknown) => ({ id: 'evt_1', type, created: 1_800_000_000, data: { object } }) as unknown as Stripe.Event;

  it('checkout concluído de assinatura traz assinatura, cliente e conta', () => {
    expect(eventoDoStripe(evento('checkout.session.completed', { mode: 'subscription', subscription: 'sub_1', customer: 'cus_1', client_reference_id: 'conta_1' }))).toMatchObject({
      id: 'evt_1',
      assinaturaId: 'sub_1',
      clienteId: 'cus_1',
      contaId: 'conta_1',
    });
    expect(eventoDoStripe(evento('checkout.session.completed', { mode: 'payment' })).assinaturaId).toBeNull();
  });

  it('assinatura criada, atualizada e apagada', () => {
    for (const tipo of ['customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted']) {
      expect(eventoDoStripe(evento(tipo, { id: 'sub_2', customer: 'cus_2', metadata: { conta: 'conta_2' } }))).toMatchObject({ assinaturaId: 'sub_2', clienteId: 'cus_2', contaId: 'conta_2' });
    }
  });

  it('cobrança recusada: acha a assinatura na fatura e guarda a hora do aviso', () => {
    const e = eventoDoStripe(evento('invoice.payment_failed', { customer: 'cus_3', parent: { subscription_details: { subscription: 'sub_3', metadata: { conta: 'conta_3' } } } }));
    expect(e).toMatchObject({ tipo: 'invoice.payment_failed', assinaturaId: 'sub_3', clienteId: 'cus_3', contaId: 'conta_3', criadoEm: new Date(1_800_000_000 * 1000).toISOString() });
  });

  it('outros tipos não trazem assinatura', () => {
    expect(eventoDoStripe(evento('customer.created', { id: 'cus_x' })).assinaturaId).toBeNull();
  });
});

describe('assinatura do webhook (generateTestHeaderString)', () => {
  const cobranca = new CobrancaStripe(stripe as unknown as ClienteStripe, { produtos: PRODUTOS, segredoWebhook: SEGREDO });
  const corpo = JSON.stringify({ id: 'evt_9', object: 'event', type: 'customer.subscription.updated', created: 1_800_000_000, data: { object: { id: 'sub_9', customer: 'cus_9', metadata: {} } } });
  const cabecalho = (payload: string, secret = SEGREDO, timestamp?: number) =>
    stripe.webhooks.generateTestHeaderString({ payload, secret, ...(timestamp ? { timestamp } : {}) });

  it('aceita o corpo cru com a assinatura certa', async () => {
    await expect(cobranca.lerEvento(corpo, cabecalho(corpo))).resolves.toMatchObject({ id: 'evt_9', assinaturaId: 'sub_9' });
  });

  it('recusa: sem cabeçalho, segredo errado, corpo alterado (inclusive só espaços) e carimbo velho', async () => {
    await expect(cobranca.lerEvento(corpo, null)).rejects.toBeInstanceOf(ErroAvisoInvalido);
    await expect(cobranca.lerEvento(corpo, cabecalho(corpo, 'whsec_outro_segredo'))).rejects.toBeInstanceOf(ErroAvisoInvalido);
    await expect(cobranca.lerEvento(corpo + ' ', cabecalho(corpo))).rejects.toBeInstanceOf(ErroAvisoInvalido);
    await expect(cobranca.lerEvento(JSON.stringify(JSON.parse(corpo), null, 2), cabecalho(corpo))).rejects.toBeInstanceOf(ErroAvisoInvalido);
    const velho = Math.floor(Date.now() / 1000) - 3600;
    await expect(cobranca.lerEvento(corpo, cabecalho(corpo, SEGREDO, velho))).rejects.toBeInstanceOf(ErroAvisoInvalido);
  });
});

describe('checkout na Stripe', () => {
  /** Preço do catálogo como a Stripe devolve, igual ao contrato (PRECOS) salvo o que o teste mudar. */
  function preco(plano: 'pro' | 'fluente', ciclo: 'mensal' | 'anual', extra: Partial<PrecoStripe> = {}): PrecoStripe {
    return {
      id: `price_${plano}_${ciclo}`,
      active: true,
      currency: 'brl',
      unit_amount: PRECOS[plano][ciclo],
      lookup_key: `${plano}_${ciclo}`,
      product: PRODUTOS[plano],
      recurring: { interval: ciclo === 'anual' ? 'year' : 'month', interval_count: 1 },
      ...extra,
    };
  }

  function clienteComCatalogo(catalogo: PrecoStripe[]) {
    const chamadas: { precos: Stripe.PriceListParams[]; sessoes: Stripe.Checkout.SessionCreateParams[] } = { precos: [], sessoes: [] };
    const falso = {
      prices: {
        list: async (p: Stripe.PriceListParams) => (chamadas.precos.push(p), { data: catalogo.filter((x) => p.lookup_keys?.includes(x.lookup_key ?? '')) }),
      },
      checkout: {
        sessions: {
          create: async (p: Stripe.Checkout.SessionCreateParams) => (chamadas.sessoes.push(p), { url: 'https://checkout.exemplo/abc' }),
        },
      },
    } as unknown as ClienteStripe;
    return { cobranca: new CobrancaStripe(falso, { produtos: PRODUTOS, segredoWebhook: SEGREDO }), chamadas };
  }

  const PEDIDO = { clienteId: 'cus_1', contaId: 'conta_1', plano: 'fluente', ciclo: 'anual', urlSucesso: 'http://x/ok', urlCancelado: 'http://x/nao' } as const;

  it('cobra o preço do catálogo achado pela lookup_key, com as marcas da conta (sem price_data)', async () => {
    const { cobranca, chamadas } = clienteComCatalogo([preco('pro', 'mensal'), preco('fluente', 'anual')]);
    const r = await cobranca.criarCheckout(PEDIDO);
    expect(r.url).toBe('https://checkout.exemplo/abc');
    expect(chamadas.precos).toEqual([{ lookup_keys: ['fluente_anual'], active: true }]);
    expect(chamadas.sessoes[0]).toMatchObject({
      mode: 'subscription',
      customer: 'cus_1',
      client_reference_id: 'conta_1',
      locale: 'pt-BR',
      line_items: [{ price: 'price_fluente_anual', quantity: 1 }],
      metadata: { conta: 'conta_1', plano: 'fluente', ciclo: 'anual' },
      subscription_data: { metadata: { conta: 'conta_1', plano: 'fluente', ciclo: 'anual' } },
      success_url: 'http://x/ok',
      cancel_url: 'http://x/nao',
    });
    expect(JSON.stringify(chamadas.sessoes[0])).not.toContain('price_data');
  });

  it('cada plano e ciclo usa a sua chave: pro_mensal, pro_anual, fluente_mensal, fluente_anual', async () => {
    const todos = (['pro', 'fluente'] as const).flatMap((plano) => (['mensal', 'anual'] as const).map((ciclo) => preco(plano, ciclo)));
    const { cobranca, chamadas } = clienteComCatalogo(todos);
    for (const plano of ['pro', 'fluente'] as const) {
      for (const ciclo of ['mensal', 'anual'] as const) await cobranca.criarCheckout({ ...PEDIDO, plano, ciclo });
    }
    expect(chamadas.precos.map((p) => p.lookup_keys?.[0])).toEqual(['pro_mensal', 'pro_anual', 'fluente_mensal', 'fluente_anual']);
    expect(chamadas.sessoes.map((s) => s.line_items?.[0])).toEqual(
      todos.map((p) => ({ price: p.id, quantity: 1 })),
    );
  });

  it('preço que não está no catálogo: erro que manda rodar o script, e nenhuma página de pagamento', async () => {
    const { cobranca, chamadas } = clienteComCatalogo([preco('pro', 'mensal')]);
    const erro = await cobranca.criarCheckout(PEDIDO).catch((e) => e);
    expect(erro).toBeInstanceOf(ErroCatalogo);
    expect(erro.message).toContain('fluente_anual');
    expect(erro.message).toContain('npm run catalogo');
    expect(chamadas.sessoes).toEqual([]);
  });

  it.each([
    ['valor', { unit_amount: PRECOS.fluente.anual - 100 }, `valor ${PRECOS.fluente.anual - 100} centavos`],
    ['moeda', { currency: 'usd' }, 'moeda usd'],
    ['intervalo', { recurring: { interval: 'month', interval_count: 1 } }, 'cobrança a cada 1 month'],
    ['produto', { product: 'prod_pro' }, 'produto diferente'],
    ['cobrança única', { recurring: null }, 'cobrança única'],
  ] as const)('preço do catálogo com %s diferente do contrato: não abre o checkout', async (_nome, extra, trecho) => {
    const { cobranca, chamadas } = clienteComCatalogo([preco('fluente', 'anual', extra as Partial<PrecoStripe>)]);
    const erro = await cobranca.criarCheckout(PEDIDO).catch((e) => e);
    expect(erro).toBeInstanceOf(ErroCatalogo);
    expect(erro.message).toContain(trecho);
    expect(chamadas.sessoes).toEqual([]);
  });
});

describe('encerrar o cliente na Stripe (excluir a conta)', () => {
  function clienteComSessoesESubs(erros: { expirar?: number; cancelar?: number } = {}) {
    const feito: string[] = [];
    const falha = (statusCode: number) => Object.assign(new Error('falha'), { statusCode });
    const falso = {
      checkout: {
        sessions: {
          list: async (p: { customer?: string; status?: string }) => (feito.push(`listar sessões ${p.customer} ${p.status}`), { data: [{ id: 'cs_1' }, { id: 'cs_2' }] }),
          expire: async (id: string) => {
            feito.push(`fechar ${id}`);
            if (erros.expirar && id === 'cs_1') throw falha(erros.expirar);
            return {};
          },
        },
      },
      subscriptions: {
        list: async (p: { customer?: string }) => (
          feito.push(`listar assinaturas ${p.customer}`),
          { data: [{ id: 'sub_1', status: 'active' }, { id: 'sub_2', status: 'past_due' }, { id: 'sub_3', status: 'canceled' }, { id: 'sub_4', status: 'incomplete_expired' }] }
        ),
        cancel: async (id: string) => {
          feito.push(`cancelar ${id}`);
          if (erros.cancelar && id === 'sub_1') throw falha(erros.cancelar);
          return {};
        },
      },
    } as unknown as ClienteStripe;
    return { cobranca: new CobrancaStripe(falso, { produtos: PRODUTOS, segredoWebhook: SEGREDO }), feito };
  }

  it('fecha as páginas abertas ANTES de listar as assinaturas, e cancela só as que ainda valem', async () => {
    const { cobranca, feito } = clienteComSessoesESubs();
    expect(await cobranca.encerrarCliente('cus_1')).toBe(2);
    expect(feito).toEqual([
      'listar sessões cus_1 open',
      'fechar cs_1',
      'fechar cs_2',
      'listar assinaturas cus_1',
      'cancelar sub_1',
      'cancelar sub_2',
    ]);
  });

  it('página que já foi paga ou venceu (400) e assinatura que já sumiu (404) não são erro', async () => {
    const { cobranca } = clienteComSessoesESubs({ expirar: 400, cancelar: 404 });
    expect(await cobranca.encerrarCliente('cus_1')).toBe(1); // a sub_1 sumiu, só a sub_2 foi cancelada agora
  });

  it('outras falhas da Stripe propagam (a conta não pode ser apagada com a cobrança viva)', async () => {
    await expect(clienteComSessoesESubs({ cancelar: 500 }).cobranca.encerrarCliente('cus_1')).rejects.toThrow('falha');
    await expect(clienteComSessoesESubs({ expirar: 500 }).cobranca.encerrarCliente('cus_1')).rejects.toThrow('falha');
  });
});
