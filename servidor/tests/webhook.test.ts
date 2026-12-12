import { describe, expect, it } from 'vitest';
import type { ErroServidor } from '../src/app-compartilhado';
import { CAMINHO_WEBHOOK, DIA, HORA, assinarComId, chamar, conta, entrar, entregar, json, montar } from './ajudas';

async function contaPaga() {
  const t = montar();
  const { sessao } = await entrar(t.app);
  const pago = await assinarComId(t, sessao.tokenAcesso);
  return { t, token: sessao.tokenAcesso, ...pago };
}

describe('assinatura do aviso (webhook)', () => {
  it('aviso com assinatura válida é aceito', async () => {
    const { t, subId } = await contaPaga();
    const r = await entregar(t, t.stripe.recuperarPagamento(subId));
    expect(r.status).toBe(200);
    expect(await json(r)).toEqual({ recebido: true });
  });

  it('sem cabeçalho, com cabeçalho trocado ou com o corpo adulterado: 400 entrada_invalida e nada muda', async () => {
    const { t, token, subId } = await contaPaga();
    const aviso = t.stripe.falharPagamento(subId);

    const semCabecalho = await chamar(t.app, 'POST', CAMINHO_WEBHOOK, { corpoCru: aviso.corpo });
    expect(semCabecalho.status).toBe(400);
    expect((await json<ErroServidor>(semCabecalho)).erro.codigo).toBe('entrada_invalida');

    const outroSegredo = await entregar(t, { corpo: aviso.corpo, cabecalho: 't=1,v1=' + '0'.repeat(64) });
    expect(outroSegredo.status).toBe(400);

    const adulterado = await entregar(t, { corpo: aviso.corpo.replace('invoice.payment_failed', 'invoice.payment_succeeded'), cabecalho: aviso.cabecalho });
    expect(adulterado.status).toBe(400);

    // Os avisos recusados não mexeram na assinatura: segue ativa.
    expect((await conta(t.app, token)).assinatura?.status).toBe('ativa');
  });

  it('corpo acima de 256 KB é barrado com 413 antes da conferência da assinatura (e o log não leva o corpo)', async () => {
    const { t } = await contaPaga();
    const enorme = JSON.stringify({ lixo: 'x'.repeat(300 * 1024) });
    const r = await chamar(t.app, 'POST', CAMINHO_WEBHOOK, { corpoCru: enorme, cabecalhos: { 'stripe-signature': 't=1,v1=abc', 'content-type': 'application/json' } });
    expect(r.status).toBe(413);
    expect((await json<ErroServidor>(r)).erro.codigo).toBe('entrada_invalida');
    // Nem chegou a conferir a assinatura: nenhum aviso de "assinatura inválida" no log.
    expect(t.linhasDeLog.join('\n')).not.toContain('webhook_assinatura_invalida');
    expect(t.linhasDeLog.join('\n')).not.toContain('xxxx');
  });

  it('corpo grande, mas dentro do teto (200 KB), ainda chega à conferência da assinatura', async () => {
    const { t } = await contaPaga();
    const grande = JSON.stringify({ lixo: 'x'.repeat(200 * 1024) });
    const r = await chamar(t.app, 'POST', CAMINHO_WEBHOOK, { corpoCru: grande, cabecalhos: { 'stripe-signature': 't=1,v1=abc', 'content-type': 'application/json' } });
    expect(r.status).toBe(400);
    expect(t.linhasDeLog.join('\n')).toContain('webhook_assinatura_invalida');
  });

  it('o mesmo aviso entregue duas vezes só é processado uma vez', async () => {
    const { t, token, subId } = await contaPaga();
    const aviso = t.stripe.falharPagamento(subId);
    let gravacoes = 0;
    const original = t.banco.salvarAssinatura.bind(t.banco);
    t.banco.salvarAssinatura = async (a) => {
      gravacoes++;
      return original(a);
    };
    expect(await json(await entregar(t, aviso))).toEqual({ recebido: true });
    expect(await json(await entregar(t, aviso))).toEqual({ recebido: true, duplicado: true });
    expect(await json(await entregar(t, aviso))).toEqual({ recebido: true, duplicado: true });
    expect(gravacoes).toBe(1);
    expect((await conta(t.app, token)).assinatura?.status).toBe('atrasada');
  });

  it('aviso de assinatura que não é nossa (outro produto) é ignorado sem erro', async () => {
    const { t, token } = await contaPaga();
    const aviso = t.stripe.assinar('customer.subscription.updated', {
      id: 'sub_de_outro_projeto',
      object: 'subscription',
      status: 'canceled',
      customer: 'cus_qualquer',
      metadata: {},
      items: { data: [{ current_period_end: 1, price: { product: 'prod_de_outro_projeto', recurring: { interval: 'month' } } }] },
    });
    const r = await entregar(t, aviso);
    expect(r.status).toBe(200);
    expect((await conta(t.app, token)).plano).toBe('pro');
  });

  it('evento que não é de assinatura (ex.: cliente criado) responde 200 e é ignorado', async () => {
    const { t } = await contaPaga();
    const r = await entregar(t, t.stripe.assinar('customer.created', { id: 'cus_x', object: 'customer' }));
    expect(r.status).toBe(200);
    expect(await json(r)).toEqual({ recebido: true, ignorado: true });
  });

  it('erro ao processar responde 503 e o mesmo aviso pode ser reenviado depois', async () => {
    const { t, token, subId } = await contaPaga();
    const aviso = t.stripe.falharPagamento(subId);
    const original = t.banco.salvarAssinatura.bind(t.banco);
    t.banco.salvarAssinatura = async () => {
      throw new Error('banco fora do ar');
    };
    const falha = await entregar(t, aviso);
    expect(falha.status).toBe(503);
    expect((await json<ErroServidor>(falha)).erro.codigo).toBe('indisponivel');

    t.banco.salvarAssinatura = original;
    const reenvio = await entregar(t, aviso);
    expect(reenvio.status).toBe(200);
    expect(await json(reenvio)).toEqual({ recebido: true });
    expect((await conta(t.app, token)).assinatura?.status).toBe('atrasada');
  });
});

describe('estado da assinatura pelos avisos', () => {
  it('pagamento recusado: atrasada, mas o plano pago continua; ao normalizar, volta a ativa', async () => {
    const { t, token, subId } = await contaPaga();
    await entregar(t, t.stripe.falharPagamento(subId));
    const atrasada = await conta(t.app, token);
    expect(atrasada.plano).toBe('pro');
    expect(atrasada.assinatura?.status).toBe('atrasada');

    await entregar(t, t.stripe.recuperarPagamento(subId));
    const normal = await conta(t.app, token);
    expect(normal.plano).toBe('pro');
    expect(normal.assinatura?.status).toBe('ativa');
  });

  it('assinatura encerrada na Stripe leva a conta de volta ao Grátis', async () => {
    const { t, token, subId } = await contaPaga();
    await entregar(t, t.stripe.encerrar(subId));
    const c = await conta(t.app, token);
    expect(c.plano).toBe('gratis');
    expect(c.assinatura).toMatchObject({ status: 'cancelada' });
  });
});

describe('carência de 7 dias do pagamento atrasado', () => {
  it('o plano pago vale por 7 dias da primeira falha; passado isso, volta ao Grátis, e normalizar devolve o plano', async () => {
    const { t, token, subId } = await contaPaga();
    const falhou = t.relogio.agora();
    await entregar(t, t.stripe.falharPagamento(subId));

    const fim = new Date(falhou.getTime() + 7 * DIA).toISOString();
    const inicio = await conta(t.app, token);
    expect(inicio.plano).toBe('pro');
    // `ateEm` de uma assinatura atrasada é o fim da carência.
    expect(inicio.assinatura).toMatchObject({ status: 'atrasada', ateEm: fim });

    // Um pouco antes de 7 dias: ainda é Pro (o token da sessão dura 1 h, então entra de novo a cada salto).
    t.relogio.definir(new Date(falhou.getTime() + 7 * DIA - 1000).toISOString());
    const quase = await conta(t.app, (await entrar(t.app)).sessao.tokenAcesso);
    expect(quase.plano).toBe('pro');
    expect(quase.uso.limiteDia).toBeNull();

    // Passou da carência: Grátis, com o limite diário, mas a assinatura segue listada como atrasada.
    t.relogio.definir(new Date(falhou.getTime() + 7 * DIA + 1000).toISOString());
    const { sessao } = await entrar(t.app);
    const depois = await conta(t.app, sessao.tokenAcesso);
    expect(depois.plano).toBe('gratis');
    expect(depois.uso.limiteDia).toBe(10);
    expect(depois.assinatura?.status).toBe('atrasada');

    // O pagamento normalizou: o plano pago volta.
    await entregar(t, t.stripe.recuperarPagamento(subId));
    const normal = await conta(t.app, sessao.tokenAcesso);
    expect(normal.plano).toBe('pro');
    expect(normal.assinatura?.status).toBe('ativa');
  });

  it('a carência conta da PRIMEIRA falha: novas tentativas recusadas não estendem o prazo', async () => {
    const { t, token, subId } = await contaPaga();
    const primeira = t.relogio.agora();
    await entregar(t, t.stripe.falharPagamento(subId));
    t.relogio.avancar(3 * DIA);
    await entregar(t, t.stripe.falharPagamento(subId)); // a Stripe tenta de novo e falha de novo
    t.relogio.avancar(3 * DIA);
    expect((await conta(t.app, (await entrar(t.app)).sessao.tokenAcesso)).plano).toBe('pro'); // dia 6
    t.relogio.avancar(1 * DIA + HORA);
    const { sessao } = await entrar(t.app); // dia 7 e 1 hora
    const c = await conta(t.app, sessao.tokenAcesso);
    expect(c.plano).toBe('gratis');
    expect(c.assinatura?.ateEm).toBe(new Date(primeira.getTime() + 7 * DIA).toISOString());
    void token;
  });

  it('depois de normalizar, uma falha nova começa outra carência de 7 dias', async () => {
    const { t, subId } = await contaPaga();
    await entregar(t, t.stripe.falharPagamento(subId));
    t.relogio.avancar(5 * DIA);
    await entregar(t, t.stripe.recuperarPagamento(subId));
    t.relogio.avancar(10 * DIA);
    const segunda = t.relogio.agora();
    await entregar(t, t.stripe.falharPagamento(subId));
    t.relogio.avancar(6 * DIA);
    const { sessao } = await entrar(t.app);
    const c = await conta(t.app, sessao.tokenAcesso);
    expect(c.plano).toBe('pro');
    expect(c.assinatura?.ateEm).toBe(new Date(segunda.getTime() + 7 * DIA).toISOString());
  });

  it('com a carência vencida, o limite do Grátis vale de novo (11º pedido do dia dá 402)', async () => {
    const { t, subId } = await contaPaga();
    await entregar(t, t.stripe.falharPagamento(subId));
    t.relogio.avancar(8 * DIA);
    const { sessao } = await entrar(t.app);
    for (let i = 0; i < 10; i++) {
      expect((await chamar(t.app, 'POST', '/v1/tutor/explicar', { token: sessao.tokenAcesso, corpo: { texto: 'Hello there' } })).status).toBe(200);
    }
    const r = await chamar(t.app, 'POST', '/v1/tutor/explicar', { token: sessao.tokenAcesso, corpo: { texto: 'Hello there' } });
    expect(r.status).toBe(402);
    expect((await json<ErroServidor>(r)).erro.limite).toMatchObject({ plano: 'gratis', tipo: 'dia' });
  });

  it('quem está atrasado não abre outro checkout nem cancela como se estivesse em dia: usa o portal', async () => {
    const { t, token, subId } = await contaPaga();
    await entregar(t, t.stripe.falharPagamento(subId));
    const outro = await chamar(t.app, 'POST', '/v1/assinatura/checkout', { token, corpo: { plano: 'fluente', ciclo: 'mensal' } });
    expect(outro.status).toBe(400);
    expect((await chamar(t.app, 'POST', '/v1/assinatura/portal', { token })).status).toBe(200);
  });
});
