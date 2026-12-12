import { describe, expect, it } from 'vitest';
import { PRECOS, ROTAS, type Ciclo, type Conta, type ErroServidor, type PlanoPago } from '../src/app-compartilhado';
import { CICLOS, PLANOS_PAGOS, PRODUTO_PADRAO, ErroCatalogo, chavePreco, sincronizarCatalogo, type ClienteCatalogo, type OpcoesCatalogo } from '../src/cobranca/catalogo';
import { rodarCatalogo } from '../src/cobranca/catalogo-cli';
import { PRODUTOS_LOCAIS, StripeFalso } from '../src/cobranca/stripe-falso';
import { assinarComId, chamar, conta, entrar, entregar, json, montar } from './ajudas';

const COMBINACOES = PLANOS_PAGOS.flatMap((plano) => CICLOS.map((ciclo) => [plano, ciclo] as [PlanoPago, Ciclo]));

/** Conta nova da Stripe (sem produtos nem preços) e o que foi criado nela. */
function contaNova() {
  const stripe = new StripeFalso('http://servidor.teste', undefined, { catalogoVazio: true });
  const criados = { produtos: 0, precos: 0 };
  const cliente: ClienteCatalogo = {
    products: {
      ...stripe.products,
      create: async (p) => ((criados.produtos += 1), stripe.products.create(p)),
    },
    prices: {
      list: stripe.prices.list,
      create: async (p) => ((criados.precos += 1), stripe.prices.create(p)),
    },
  };
  return { stripe, cliente, criados };
}

const sincronizar = (cliente: ClienteCatalogo, extra: Partial<OpcoesCatalogo> = {}) => sincronizarCatalogo(cliente, { produtos: {}, modo: 'criar', ...extra });

describe('catálogo da Stripe: sincronizarCatalogo', () => {
  it('conta nova: cria os 2 produtos e os 4 preços com os valores de PRECOS', async () => {
    const { stripe, cliente } = contaNova();
    const r = await sincronizar(cliente);
    expect(r.pronto).toBe(true);
    expect(r.produtos).toEqual([
      { plano: 'pro', id: PRODUTO_PADRAO.pro, situacao: 'criado' },
      { plano: 'fluente', id: PRODUTO_PADRAO.fluente, situacao: 'criado' },
    ]);
    expect(r.precos.map((p) => [p.chave, p.situacao])).toEqual([
      ['pro_mensal', 'criado'],
      ['pro_anual', 'criado'],
      ['fluente_mensal', 'criado'],
      ['fluente_anual', 'criado'],
    ]);
    for (const [plano, ciclo] of COMBINACOES) {
      const { data } = await stripe.prices.list({ lookup_keys: [chavePreco(plano, ciclo)], active: true });
      expect(data).toHaveLength(1);
      expect(data[0]).toMatchObject({
        currency: 'brl',
        unit_amount: PRECOS[plano][ciclo],
        product: PRODUTO_PADRAO[plano],
        recurring: { interval: ciclo === 'anual' ? 'year' : 'month', interval_count: 1 },
        lookup_key: chavePreco(plano, ciclo),
      });
    }
  });

  it('rodar de novo não cria nada (idempotente)', async () => {
    const { cliente, criados } = contaNova();
    await sincronizar(cliente);
    expect(criados).toEqual({ produtos: 2, precos: 4 });
    const de_novo = await sincronizar(cliente);
    expect(criados).toEqual({ produtos: 2, precos: 4 });
    expect(de_novo.pronto).toBe(true);
    expect(de_novo.produtos.every((p) => p.situacao === 'ok')).toBe(true);
    expect(de_novo.precos.every((p) => p.situacao === 'ok')).toBe(true);
  });

  it('usa os produtos que já existem (ids do ambiente) e põe os preços neles', async () => {
    const { stripe, cliente, criados } = contaNova();
    await stripe.products.create({ id: 'prod_ABC', name: 'Pro' });
    await stripe.products.create({ id: 'prod_DEF', name: 'Fluente' });
    const r = await sincronizar(cliente, { produtos: { pro: 'prod_ABC', fluente: 'prod_DEF' } });
    expect(criados.produtos).toBe(0);
    expect(r.produtos.map((p) => [p.id, p.situacao])).toEqual([['prod_ABC', 'ok'], ['prod_DEF', 'ok']]);
    const { data } = await stripe.prices.list({ lookup_keys: ['fluente_anual'], active: true });
    expect(data[0]?.product).toBe('prod_DEF');
  });

  it('id de produto do ambiente que não existe na conta: erro, sem criar produto com id errado', async () => {
    const { cliente, criados } = contaNova();
    const erro = await sincronizar(cliente, { produtos: { pro: 'prod_digitado_errado' } }).catch((e) => e);
    expect(erro).toBeInstanceOf(ErroCatalogo);
    expect(erro.message).toContain('prod_digitado_errado');
    expect(erro.message).toContain('STRIPE_PRODUTO_PRO');
    expect(criados).toEqual({ produtos: 0, precos: 0 });
  });

  it('produto arquivado: erro explicando como resolver', async () => {
    const { stripe, cliente } = contaNova();
    await stripe.products.create({ id: 'prod_velho', name: 'Pro' });
    await stripe.products.update('prod_velho', { active: false });
    const erro = await sincronizar(cliente, { produtos: { pro: 'prod_velho' } }).catch((e) => e);
    expect(erro).toBeInstanceOf(ErroCatalogo);
    expect(erro.message).toMatch(/arquivado/);
  });

  it('conferir: não cria nada e diz o que falta', async () => {
    const { cliente, criados } = contaNova();
    const r = await sincronizar(cliente, { modo: 'conferir' });
    expect(criados).toEqual({ produtos: 0, precos: 0 });
    expect(r.pronto).toBe(false);
    expect(r.produtos.every((p) => p.situacao === 'faltando')).toBe(true);
    expect(r.precos.every((p) => p.situacao === 'faltando' && p.id === null)).toBe(true);

    await sincronizar(cliente);
    expect((await sincronizar(cliente, { modo: 'conferir' })).pronto).toBe(true);
  });

  it('preço com valor diferente do contrato: avisa e não mexe (modo criar); troca só com --atualizar', async () => {
    const { stripe, cliente } = contaNova();
    await sincronizar(cliente);
    const antes = (await stripe.prices.list({ lookup_keys: ['pro_mensal'], active: true })).data[0]!;

    // O contrato (PRECOS) passou a cobrar R$ 24,90 no Pro mensal.
    const novosPrecos = { ...PRECOS, pro: { ...PRECOS.pro, mensal: 2490 } };
    const sem = await sincronizar(cliente, { precos: novosPrecos });
    expect(sem.pronto).toBe(false);
    const item = sem.precos.find((p) => p.chave === 'pro_mensal')!;
    expect(item).toMatchObject({ situacao: 'diferente', id: antes.id });
    expect(item.problemas[0]).toContain(`valor ${PRECOS.pro.mensal} centavos (esperado 2490)`);
    expect((await stripe.prices.list({ lookup_keys: ['pro_mensal'], active: true })).data[0]?.id).toBe(antes.id);

    const com = await sincronizar(cliente, { precos: novosPrecos, modo: 'atualizar' });
    expect(com.pronto).toBe(true);
    const novo = com.precos.find((p) => p.chave === 'pro_mensal')!;
    expect(novo.situacao).toBe('atualizado');
    expect(novo.id).not.toBe(antes.id);
    const agora = (await stripe.prices.list({ lookup_keys: ['pro_mensal'], active: true })).data;
    expect(agora.map((p) => [p.id, p.unit_amount])).toEqual([[novo.id, 2490]]);
    // O preço antigo continua ativo, só sem a chave (quem já assina por ele segue pagando o valor antigo).
    const antigo = (await stripe.prices.list({ product: PRODUTO_PADRAO.pro, active: true })).data.find((p) => p.id === antes.id);
    expect(antigo).toMatchObject({ unit_amount: PRECOS.pro.mensal, lookup_key: null });

    // E rodar de novo com o mesmo valor não troca outra vez.
    const outra = await sincronizar(cliente, { precos: novosPrecos, modo: 'atualizar' });
    expect(outra.precos.every((p) => p.situacao === 'ok')).toBe(true);
  });

  it('preço da chave arquivado no Dashboard: cria um novo e a chave passa para ele', async () => {
    const { stripe, cliente } = contaNova();
    await sincronizar(cliente);
    stripe.arquivarPreco('fluente_anual');
    const r = await sincronizar(cliente);
    expect(r.pronto).toBe(true);
    expect(r.precos.find((p) => p.chave === 'fluente_anual')?.situacao).toBe('criado');
    expect((await stripe.prices.list({ lookup_keys: ['fluente_anual'], active: true })).data).toHaveLength(1);
  });

  it('chave no preço do produto errado: diferente (produto)', async () => {
    const { stripe, cliente } = contaNova();
    await sincronizar(cliente);
    await stripe.prices.create(
      { currency: 'brl', unit_amount: PRECOS.fluente.mensal, recurring: { interval: 'month' }, product: PRODUTO_PADRAO.pro, lookup_key: 'fluente_mensal', transfer_lookup_key: true },
    );
    const r = await sincronizar(cliente);
    expect(r.pronto).toBe(false);
    expect(r.precos.find((p) => p.chave === 'fluente_mensal')?.problemas).toEqual(['produto diferente do configurado']);
  });

  it('a Stripe falsa recusa uma chave repetida sem transferência, como a real', async () => {
    const { stripe, cliente } = contaNova();
    await sincronizar(cliente);
    const erro = await stripe.prices
      .create({ currency: 'brl', unit_amount: 100, recurring: { interval: 'month' }, product: PRODUTO_PADRAO.pro, lookup_key: 'pro_mensal' })
      .catch((e) => e);
    expect(erro).toMatchObject({ statusCode: 400 });
  });
});

describe('catálogo da Stripe: o script (rodarCatalogo)', () => {
  const CHAVE_TESTE = ['sk', 'test', '51AbCdEfGhIjKlMnOpQrStUv'].join('_');
  const CHAVE_REAL = ['sk', 'live', '51ZyXwVuTsRqPoNmLkJiHgFe'].join('_');

  async function rodar(argumentos: string[], ambiente: Record<string, string | undefined>, falsa = contaNova()) {
    const saida: string[] = [];
    const chavesRecebidas: string[] = [];
    const codigo = await rodarCatalogo({
      argumentos,
      ambiente,
      criarCliente: (chave) => (chavesRecebidas.push(chave), falsa.cliente),
      escrever: (linha) => saida.push(linha),
    });
    return { codigo, texto: saida.join('\n'), chavesRecebidas, ...falsa };
  }

  it('com a chave de teste: cria, sai com 0 e mostra os ids dos produtos para o ambiente', async () => {
    const r = await rodar([], { STRIPE_SECRET_KEY: CHAVE_TESTE });
    expect(r.codigo).toBe(0);
    expect(r.chavesRecebidas).toEqual([CHAVE_TESTE]);
    expect(r.texto).toContain('modo de teste');
    expect(r.texto).toContain(`STRIPE_PRODUTO_PRO=${PRODUTO_PADRAO.pro}`);
    expect(r.texto).toContain(`STRIPE_PRODUTO_FLUENTE=${PRODUTO_PADRAO.fluente}`);
    for (const chave of ['pro_mensal', 'pro_anual', 'fluente_mensal', 'fluente_anual']) expect(r.texto).toContain(chave);
    expect(r.texto).toContain('R$ 19,90 por mês');
    expect(r.texto).toContain('R$ 399,00 por ano');
    expect(r.texto).not.toContain(CHAVE_TESTE);
    expect(r.criados).toEqual({ produtos: 2, precos: 4 });
  });

  it('segunda rodada: nada novo', async () => {
    const falsa = contaNova();
    await rodar([], { STRIPE_SECRET_KEY: CHAVE_TESTE }, falsa);
    const r = await rodar([], { STRIPE_SECRET_KEY: CHAVE_TESTE, STRIPE_PRODUTO_PRO: PRODUTO_PADRAO.pro, STRIPE_PRODUTO_FLUENTE: PRODUTO_PADRAO.fluente }, falsa);
    expect(r.codigo).toBe(0);
    expect(r.criados).toEqual({ produtos: 2, precos: 4 });
    expect(r.texto).not.toContain('criado agora');
  });

  it('--conferir: não cria nada e sai com 1 se faltar', async () => {
    const r = await rodar(['--conferir'], { STRIPE_SECRET_KEY: CHAVE_TESTE });
    expect(r.codigo).toBe(1);
    expect(r.criados).toEqual({ produtos: 0, precos: 0 });
    expect(r.texto).toContain('FALTANDO');
    expect(r.texto).toContain('Só conferindo');
  });

  it('chave do modo real sem --producao: recusa antes de falar com a Stripe e não imprime a chave', async () => {
    const r = await rodar([], { STRIPE_SECRET_KEY: CHAVE_REAL });
    expect(r.codigo).toBe(2);
    expect(r.chavesRecebidas).toEqual([]);
    expect(r.texto).toContain('--producao');
    expect(r.texto).not.toContain(CHAVE_REAL);
    expect(r.criados).toEqual({ produtos: 0, precos: 0 });
  });

  it('chave do modo real com --producao: segue, avisando que é o modo real', async () => {
    const r = await rodar(['--producao'], { STRIPE_SECRET_KEY: CHAVE_REAL });
    expect(r.codigo).toBe(0);
    expect(r.texto).toContain('modo REAL');
    expect(r.texto).not.toContain(CHAVE_REAL);
  });

  it.each([
    ['sem chave', {}, 'Falta STRIPE_SECRET_KEY'],
    ['chave vazia', { STRIPE_SECRET_KEY: '  ' }, 'Falta STRIPE_SECRET_KEY'],
    ['chave pública', { STRIPE_SECRET_KEY: ['pk', 'test', '51AbCdEfGhIjKlMn'].join('_') }, 'não parece uma chave secreta'],
    ['texto qualquer', { STRIPE_SECRET_KEY: 'minha-chave-123' }, 'não parece uma chave secreta'],
  ])('%s: sai com 2 sem falar com a Stripe', async (_nome, ambiente, trecho) => {
    const r = await rodar([], ambiente);
    expect(r.codigo).toBe(2);
    expect(r.texto).toContain(trecho);
    expect(r.texto).not.toContain('pk_test_51');
    expect(r.texto).not.toContain('minha-chave-123');
    expect(r.chavesRecebidas).toEqual([]);
  });

  it('opção desconhecida ou --conferir com --atualizar: sai com 2', async () => {
    expect((await rodar(['--tudo'], { STRIPE_SECRET_KEY: CHAVE_TESTE })).codigo).toBe(2);
    expect((await rodar(['--conferir', '--atualizar'], { STRIPE_SECRET_KEY: CHAVE_TESTE })).codigo).toBe(2);
  });

  it('a Stripe recusa a chave: sai com 1 e a mensagem sai sem a chave', async () => {
    const saida: string[] = [];
    const codigo = await rodarCatalogo({
      argumentos: [],
      ambiente: { STRIPE_SECRET_KEY: CHAVE_TESTE, STRIPE_PRODUTO_PRO: 'prod_x' },
      criarCliente: () =>
        ({
          products: {
            retrieve: async () => {
              throw Object.assign(new Error(`Invalid API Key provided: ${CHAVE_TESTE}`), { statusCode: 401 });
            },
          },
        }) as unknown as ClienteCatalogo,
      escrever: (linha) => saida.push(linha),
    });
    expect(codigo).toBe(1);
    expect(saida.join('\n')).toContain('401');
    expect(saida.join('\n')).not.toContain(CHAVE_TESTE);
    expect(saida.join('\n')).not.toContain('sk_test_');
  });

  it('preço diferente: sai com 1 e explica o --atualizar', async () => {
    const falsa = contaNova();
    await rodar([], { STRIPE_SECRET_KEY: CHAVE_TESTE }, falsa);
    // Alguém mexeu no catálogo: o preço Pro mensal agora tem outro valor.
    await falsa.stripe.prices.create({ currency: 'brl', unit_amount: 999, recurring: { interval: 'month' }, product: PRODUTO_PADRAO.pro, lookup_key: 'pro_mensal', transfer_lookup_key: true });
    const r = await rodar([], { STRIPE_SECRET_KEY: CHAVE_TESTE }, falsa);
    expect(r.codigo).toBe(1);
    expect(r.texto).toContain('DIFERENTE do contrato');
    expect(r.texto).toContain('--atualizar');
    const consertado = await rodar(['--atualizar'], { STRIPE_SECRET_KEY: CHAVE_TESTE }, falsa);
    expect(consertado.codigo).toBe(0);
    expect(consertado.texto).toContain('trocado por um preço novo');
  });
});

describe('checkout com o catálogo (modo local)', () => {
  it.each(COMBINACOES)('assinar %s %s cobra o preço do catálogo e a conta fica com o plano e o ciclo certos', async (plano, ciclo) => {
    const t = montar();
    const { sessao } = await entrar(t.app);
    const { conta: depois, subId } = await assinarComId(t, sessao.tokenAcesso, plano, ciclo);
    expect(depois).toMatchObject({ plano, assinatura: { ciclo, status: 'ativa' } });

    const sub = await t.stripe.subscriptions.retrieve(subId);
    expect(sub.items.data[0]?.price).toMatchObject({ id: `price_local_${chavePreco(plano, ciclo)}`, product: PRODUTOS_LOCAIS[plano] });
  });

  it('trocar de Pro mensal para Fluente anual pelo portal: o servidor passa a ver o plano novo', async () => {
    const t = montar();
    const { sessao } = await entrar(t.app);
    const { subId } = await assinarComId(t, sessao.tokenAcesso, 'pro', 'mensal');

    const aviso = t.stripe.trocarPrecoNoPortal(subId, 'fluente_anual');
    expect((await entregar(t, aviso)).status).toBe(200);

    expect(await conta(t.app, sessao.tokenAcesso)).toMatchObject({ plano: 'fluente', assinatura: { ciclo: 'anual', status: 'ativa' } });
    // Os metadados do checkout continuam dizendo pro/mensal; vale o preço cobrado.
    expect((await t.stripe.subscriptions.retrieve(subId)).metadata).toMatchObject({ plano: 'pro', ciclo: 'mensal' });
  });

  it('preço que sumiu do catálogo: o checkout não abre (503), nada é cobrado e o log diz como corrigir', async () => {
    const t = montar();
    const { sessao } = await entrar(t.app);
    t.stripe.arquivarPreco('fluente_anual');
    const r = await chamar(t.app, 'POST', ROTAS.checkout.caminho, { token: sessao.tokenAcesso, corpo: { plano: 'fluente', ciclo: 'anual' } });
    expect(r.status).toBe(503);
    expect((await json<ErroServidor>(r)).erro.codigo).toBe('indisponivel');
    expect(t.linhasDeLog.join('\n')).toContain('o preço fluente_anual não está no catálogo da Stripe');
    expect(t.linhasDeLog.join('\n')).toContain('npm run catalogo');
    // Os outros três continuam funcionando.
    const outro = await chamar(t.app, 'POST', ROTAS.checkout.caminho, { token: sessao.tokenAcesso, corpo: { plano: 'fluente', ciclo: 'mensal' } });
    expect(outro.status).toBe(200);
  });

  it('preço do catálogo com valor diferente do contrato: o checkout não abre (503)', async () => {
    const t = montar();
    const { sessao } = await entrar(t.app);
    await t.stripe.prices.create({ currency: 'brl', unit_amount: 1, recurring: { interval: 'month' }, product: PRODUTOS_LOCAIS.pro, lookup_key: 'pro_mensal', transfer_lookup_key: true });
    const r = await chamar(t.app, 'POST', ROTAS.checkout.caminho, { token: sessao.tokenAcesso, corpo: { plano: 'pro', ciclo: 'mensal' } });
    expect(r.status).toBe(503);
    expect(t.linhasDeLog.join('\n')).toContain('está diferente do contrato');
    expect((await conta(t.app, sessao.tokenAcesso)) satisfies Conta).toMatchObject({ plano: 'gratis' });
  });
});
