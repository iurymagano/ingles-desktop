import { describe, expect, it } from 'vitest';
import type { ErroServidor, RespostaCheckout, RespostaExplicar } from '../src/app-compartilhado';
import { CODIGO_LOCAL } from '../src/auth/memoria';
import { DIA, assinar, chamar, conta, entrar, json, montar } from './ajudas';

const FRASE = { texto: 'I am working here since two years.' };

describe('login', () => {
  it('pede o código, entra com 000000, cria a conta no plano Grátis e confere a sessão', async () => {
    const t = montar();
    const pedido = await chamar(t.app, 'POST', '/v1/auth/codigo', { corpo: { email: 'Pessoa@Exemplo.com ' } });
    expect(pedido.status).toBe(200);
    expect(await json(pedido)).toEqual({ enviado: true });
    expect(t.auth.codigosEnviados).toEqual(['pessoa@exemplo.com']);

    const { sessao, conta: c } = await entrar(t.app);
    expect(c).toMatchObject({ email: 'pessoa@exemplo.com', plano: 'gratis', assinatura: null, tutorAvancado: false });
    expect(c.uso).toMatchObject({ hoje: 0, limiteDia: 10, mes: 0, limiteMes: null });
    expect(new Date(sessao.expiraEm).getTime()).toBeGreaterThan(t.relogio.agora().getTime());

    expect((await conta(t.app, sessao.tokenAcesso)).email).toBe('pessoa@exemplo.com');
  });

  it('código errado ou fora do formato dá 400 codigo_invalido; e-mail ruim dá 400 entrada_invalida', async () => {
    const t = montar();
    for (const codigo of ['123456', '12', 'abcdef', '']) {
      const r = await chamar(t.app, 'POST', '/v1/auth/entrar', { corpo: { email: 'a@b.com', codigo } });
      expect(r.status).toBe(400);
      expect((await json<ErroServidor>(r)).erro.codigo).toBe('codigo_invalido');
    }
    const ruim = await chamar(t.app, 'POST', '/v1/auth/entrar', { corpo: { email: 'sem-arroba', codigo: CODIGO_LOCAL } });
    expect(ruim.status).toBe(400);
    expect((await json<ErroServidor>(ruim)).erro.codigo).toBe('entrada_invalida');
    const semCorpo = await chamar(t.app, 'POST', '/v1/auth/codigo', { corpoCru: 'isto não é json' });
    expect(semCorpo.status).toBe(400);
  });

  it('o mesmo e-mail entra na mesma conta', async () => {
    const t = montar();
    const primeira = await entrar(t.app);
    const segunda = await entrar(t.app);
    await chamar(t.app, 'POST', '/v1/tutor/explicar', { token: primeira.sessao.tokenAcesso, corpo: FRASE });
    expect((await conta(t.app, segunda.sessao.tokenAcesso)).uso.hoje).toBe(1);
  });

  it('renova a sessão, e sair invalida o token', async () => {
    const t = montar();
    const { sessao } = await entrar(t.app);
    const nova = await json<{ sessao: { tokenAcesso: string; tokenRenovacao: string } }>(
      await chamar(t.app, 'POST', '/v1/auth/renovar', { corpo: { tokenRenovacao: sessao.tokenRenovacao } }),
    );
    expect(nova.sessao.tokenAcesso).not.toBe(sessao.tokenAcesso);
    expect((await chamar(t.app, 'GET', '/v1/conta', { token: sessao.tokenAcesso })).status).toBe(401);
    expect((await chamar(t.app, 'GET', '/v1/conta', { token: nova.sessao.tokenAcesso })).status).toBe(200);

    const sair = await chamar(t.app, 'POST', '/v1/auth/sair', { token: nova.sessao.tokenAcesso });
    expect(sair.status).toBe(200);
    expect((await chamar(t.app, 'GET', '/v1/conta', { token: nova.sessao.tokenAcesso })).status).toBe(401);
    const depois = await chamar(t.app, 'POST', '/v1/auth/renovar', { corpo: { tokenRenovacao: nova.sessao.tokenRenovacao } });
    expect(depois.status).toBe(401);
  });

  it('token vencido ou ausente dá 401 nao_autenticado em português', async () => {
    const t = montar();
    const { sessao } = await entrar(t.app);
    expect((await chamar(t.app, 'GET', '/v1/conta')).status).toBe(401);
    expect((await chamar(t.app, 'GET', '/v1/conta', { token: 'qualquer-coisa' })).status).toBe(401);
    t.relogio.avancar(61 * 60_000);
    const vencido = await chamar(t.app, 'GET', '/v1/conta', { token: sessao.tokenAcesso });
    expect(vencido.status).toBe(401);
    expect((await json<ErroServidor>(vencido)).erro).toMatchObject({ codigo: 'nao_autenticado', mensagem: expect.stringContaining('Entre de novo') });
  });
});

describe('limite do plano Grátis', () => {
  it('10 pedidos por dia; o 11º dá 402 com o detalhe do limite; o contador volta à meia-noite de São Paulo', async () => {
    const t = montar();
    const { sessao } = await entrar(t.app);
    const token = sessao.tokenAcesso;

    for (let i = 1; i <= 10; i++) {
      const r = await chamar(t.app, 'POST', '/v1/tutor/explicar', { token, corpo: FRASE });
      expect(r.status).toBe(200);
      const corpo = await json<RespostaExplicar>(r);
      expect(corpo.uso).toMatchObject({ hoje: i, limiteDia: 10 });
      expect(corpo.resposta.frase_en).toBeTruthy();
    }
    const estouro = await chamar(t.app, 'POST', '/v1/tutor/explicar', { token, corpo: FRASE });
    expect(estouro.status).toBe(402);
    const erro = await json<ErroServidor>(estouro);
    expect(erro.erro.codigo).toBe('limite_atingido');
    expect(erro.erro.mensagem).toContain('10 pedidos grátis');
    expect(erro.erro.limite).toMatchObject({ plano: 'gratis', tipo: 'dia', uso: { hoje: 10, limiteDia: 10 } });
    expect((await conta(t.app, token)).uso.hoje).toBe(10);

    // Meia-noite em São Paulo (UTC-3): 03:00 UTC. O relógio inicia em 12/12 15:00 UTC.
    t.relogio.definir('2026-12-13T02:59:59.000Z');
    expect((await chamar(t.app, 'POST', '/v1/tutor/explicar', { token: (await entrar(t.app)).sessao.tokenAcesso, corpo: FRASE })).status).toBe(402);
    t.relogio.definir('2026-12-13T03:00:00.000Z');
    const { sessao: nova } = await entrar(t.app);
    expect((await conta(t.app, nova.tokenAcesso)).uso).toMatchObject({ hoje: 0, mes: 10 });
    expect((await chamar(t.app, 'POST', '/v1/tutor/explicar', { token: nova.tokenAcesso, corpo: FRASE })).status).toBe(200);
  });

  it('entrada inválida dá 400 e não conta; conversar e corrigir também contam', async () => {
    const t = montar();
    const { sessao } = await entrar(t.app);
    const token = sessao.tokenAcesso;
    for (const [rota, corpo] of [
      ['/v1/tutor/explicar', { texto: '   ' }],
      ['/v1/tutor/explicar', { texto: 'a'.repeat(501) }],
      ['/v1/tutor/corrigir', { texto: '' }],
      ['/v1/tutor/conversar', { pedido: { mensagem: '' } }],
      ['/v1/tutor/explicar', {}],
    ] as const) {
      const r = await chamar(t.app, 'POST', rota, { token, corpo });
      expect(r.status).toBe(400);
      expect((await json<ErroServidor>(r)).erro.codigo).toBe('entrada_invalida');
    }
    expect((await conta(t.app, token)).uso.hoje).toBe(0);

    const conversa = await chamar(t.app, 'POST', '/v1/tutor/conversar', {
      token,
      corpo: { pedido: { tema: 'restaurante', historico: [], mensagem: 'I go to the restaurant yesterday.' } },
    });
    expect(conversa.status).toBe(200);
    const correcao = await chamar(t.app, 'POST', '/v1/tutor/corrigir', { token, corpo: { texto: 'I go to school yesterday' } });
    expect(correcao.status).toBe(200);
    expect((await json<{ resposta: { texto_corrigido: string } }>(correcao)).resposta.texto_corrigido).toBe('I went to school yesterday.');
    expect((await conta(t.app, token)).uso.hoje).toBe(2);
  });

  it('pedido que falha por erro da IA dá 502 e não conta', async () => {
    const t = montar();
    const { sessao } = await entrar(t.app);
    const token = sessao.tokenAcesso;
    const falha = await chamar(t.app, 'POST', '/v1/tutor/explicar', { token, corpo: { texto: '!erro-rede' } });
    expect(falha.status).toBe(502);
    const erro = await json<ErroServidor>(falha);
    expect(erro.erro.codigo).toBe('erro_ia');
    expect(erro.erro.mensagem).toContain('não foi contado');
    expect((await conta(t.app, token)).uso.hoje).toBe(0);

    // Falta de chave é problema do servidor: 503, e também não conta.
    const semChave = await chamar(t.app, 'POST', '/v1/tutor/explicar', { token, corpo: { texto: '!erro-chave' } });
    expect(semChave.status).toBe(503);
    expect((await json<ErroServidor>(semChave)).erro.codigo).toBe('indisponivel');
    expect((await conta(t.app, token)).uso.hoje).toBe(0);
  });
});

describe('assinatura (pagamento falso do modo local)', () => {
  it('assina o Pro, o plano muda, o limite diário some, e cancelar mantém o acesso até o fim do período', async () => {
    const t = montar();
    const { sessao } = await entrar(t.app);
    const token = sessao.tokenAcesso;

    const checkout = await chamar(t.app, 'POST', '/v1/assinatura/checkout', { token, corpo: { plano: 'pro', ciclo: 'mensal' } });
    expect(checkout.status).toBe(200);
    const { url } = await json<RespostaCheckout>(checkout);
    expect(url).toMatch(/^http:\/\/servidor\.teste\/local\/pagar\/cs_local_\d+$/);
    expect((await conta(t.app, token)).plano).toBe('gratis'); // pagar só vale quando a URL é aberta

    const pagamento = await t.app.request(new URL(url).pathname);
    expect(pagamento.status).toBe(302);
    expect(pagamento.headers.get('location')).toBe('http://servidor.teste/retorno/sucesso');

    const pago = await conta(t.app, token);
    expect(pago.plano).toBe('pro');
    expect(pago.uso).toMatchObject({ limiteDia: null, limiteMes: 1500 });
    expect(pago.assinatura).toMatchObject({ plano: 'pro', ciclo: 'mensal', status: 'ativa' });
    expect(new Date(pago.assinatura?.ateEm ?? 0).getTime()).toBeGreaterThan(t.relogio.agora().getTime());

    for (let i = 0; i < 12; i++) {
      expect((await chamar(t.app, 'POST', '/v1/tutor/explicar', { token, corpo: FRASE })).status).toBe(200);
    }

    const cancelar = await chamar(t.app, 'POST', '/v1/assinatura/cancelar', { token });
    expect(cancelar.status).toBe(200);
    const { assinatura } = await json<{ assinatura: { status: string; ateEm: string } }>(cancelar);
    expect(assinatura.status).toBe('cancelada');
    expect(assinatura.ateEm).toBe(pago.assinatura?.ateEm);

    const aposCancelar = await conta(t.app, token);
    expect(aposCancelar.plano).toBe('pro'); // segue até o fim do período pago
    expect(aposCancelar.assinatura?.status).toBe('cancelada');

    // Cancelar de novo não muda nada.
    expect((await chamar(t.app, 'POST', '/v1/assinatura/cancelar', { token })).status).toBe(200);

    // Fim do período: a Stripe avisa que a assinatura terminou e a conta volta ao Grátis.
    // O servidor não consulta a Stripe a cada leitura: o acesso acaba porque `ateEm` passou.
    t.relogio.avancar(31 * DIA);
    const { sessao: nova } = await entrar(t.app);
    const depois = await conta(t.app, nova.tokenAcesso);
    expect(depois.plano).toBe('gratis');
    expect(depois.uso.limiteDia).toBe(10);
  });

  it('cancelar sem assinatura dá 404 sem_assinatura; portal sem ter assinado também', async () => {
    const t = montar();
    const { sessao } = await entrar(t.app);
    const r = await chamar(t.app, 'POST', '/v1/assinatura/cancelar', { token: sessao.tokenAcesso });
    expect(r.status).toBe(404);
    expect((await json<ErroServidor>(r)).erro.codigo).toBe('sem_assinatura');
    expect((await chamar(t.app, 'POST', '/v1/assinatura/portal', { token: sessao.tokenAcesso })).status).toBe(404);
  });

  it('o portal abre depois da primeira assinatura', async () => {
    const t = montar();
    const { sessao } = await entrar(t.app);
    await assinar(t, sessao.tokenAcesso, 'fluente', 'anual');
    const r = await chamar(t.app, 'POST', '/v1/assinatura/portal', { token: sessao.tokenAcesso });
    expect(r.status).toBe(200);
    expect((await json<{ url: string }>(r)).url).toBe('http://servidor.teste/retorno/portal');
  });

  it('quem já assina não abre um segundo checkout; plano e ciclo inválidos dão 400', async () => {
    const t = montar();
    const { sessao } = await entrar(t.app);
    const token = sessao.tokenAcesso;
    for (const corpo of [{}, { plano: 'gratis', ciclo: 'mensal' }, { plano: 'pro', ciclo: 'semanal' }]) {
      expect((await chamar(t.app, 'POST', '/v1/assinatura/checkout', { token, corpo })).status).toBe(400);
    }
    await assinar(t, token);
    const outro = await chamar(t.app, 'POST', '/v1/assinatura/checkout', { token, corpo: { plano: 'fluente', ciclo: 'mensal' } });
    expect(outro.status).toBe(400);
    expect((await json<ErroServidor>(outro)).erro.mensagem).toContain('Gerenciar assinatura');
  });

  it('o teto mensal do Pro dá 402 do tipo mês', async () => {
    const t = montar();
    const { usuario, sessao } = await t.auth.entrar('pessoa@exemplo.com', '000000');
    const token = sessao.tokenAcesso;
    await t.banco.garantirConta(usuario.id, usuario.email);
    await assinar(t, token);
    // Enche o mês direto no banco: 1500 chamadas HTTP seriam lentas sem mudar o que se testa.
    for (let i = 0; i < 1500; i++) await t.banco.registrarPedido(usuario.id, '2026-12-12', { limiteDia: null, limiteMes: null });
    const r = await chamar(t.app, 'POST', '/v1/tutor/explicar', { token, corpo: FRASE });
    expect(r.status).toBe(402);
    expect((await json<ErroServidor>(r)).erro.limite).toMatchObject({ plano: 'pro', tipo: 'mes', uso: { mes: 1500, limiteMes: 1500 } });
  });
});
