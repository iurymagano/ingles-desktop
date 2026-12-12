import { describe, expect, it, vi } from 'vitest';
import { ClienteServidor, type FetchLike, codigoPeloStatus, juntarUrl, lerRetryAfter } from '../../src/main/conta/cliente';
import { assinatura, conta, erroServidor, json, sessao, uso } from './ajuda-conta';

const SESSAO = sessao(1, '2026-12-12T15:00:00.000Z');

function cliente(resposta: Response | ((url: string, init: RequestInit) => Promise<Response>)) {
  const chamadas: Array<{ url: string; init: RequestInit }> = [];
  const fetch: FetchLike = (url, init) => {
    chamadas.push({ url, init });
    return typeof resposta === 'function' ? resposta(url, init) : Promise.resolve(resposta.clone());
  };
  return { c: new ClienteServidor({ base: 'https://api.exemplo.com/', fetch, timeoutMs: 200, timeoutTutorMs: 400 }), chamadas };
}

describe('ClienteServidor: pedidos', () => {
  it('pede o código com o e-mail em JSON, sem token', async () => {
    const { c, chamadas } = cliente(json(200, { enviado: true }));
    expect(await c.pedirCodigo('ana@exemplo.com')).toEqual({ ok: true, valor: undefined });
    const { url, init } = chamadas[0]!;
    expect(url).toBe('https://api.exemplo.com/v1/auth/codigo');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({ email: 'ana@exemplo.com' });
    expect((init.headers as Record<string, string>).Authorization).toBeUndefined();
    // um redirecionamento levaria o token para outro endereço
    expect(init.redirect).toBe('error');
  });

  it('entra com e-mail e código e devolve sessão e conta', async () => {
    const { c } = cliente(json(200, { sessao: SESSAO, conta: conta() }));
    const r = await c.entrar('ana@exemplo.com', '123456');
    expect(r).toEqual({ ok: true, valor: { sessao: SESSAO, conta: conta() } });
  });

  it('manda o token de acesso no cabeçalho Authorization nas rotas autenticadas', async () => {
    const { c, chamadas } = cliente(json(200, conta()));
    await c.conta('token-de-acesso');
    expect((chamadas[0]!.init.headers as Record<string, string>).Authorization).toBe('Bearer token-de-acesso');
    expect(chamadas[0]!.init.method).toBe('GET');
    expect(chamadas[0]!.init.body).toBeUndefined();
  });

  it('não chama a rede numa rota autenticada sem token', async () => {
    const { c, chamadas } = cliente(json(200, conta()));
    const r = await c.conta('');
    expect(r).toMatchObject({ ok: false, falha: { tipo: 'http', status: 401, codigo: 'nao_autenticado' } });
    expect(chamadas).toHaveLength(0);
  });

  it('renova com o token de renovação e devolve só a sessão', async () => {
    const { c, chamadas } = cliente(json(200, { sessao: SESSAO }));
    expect(await c.renovar('renov')).toEqual({ ok: true, valor: SESSAO });
    expect(JSON.parse(chamadas[0]!.init.body as string)).toEqual({ tokenRenovacao: 'renov' });
  });

  it('checkout, portal e cancelar devolvem o que a tela precisa', async () => {
    const a = cliente(json(200, { url: 'https://checkout.stripe.com/x' }));
    expect(await a.c.checkout('t', 'pro', 'anual')).toEqual({ ok: true, valor: 'https://checkout.stripe.com/x' });
    expect(JSON.parse(a.chamadas[0]!.init.body as string)).toEqual({ plano: 'pro', ciclo: 'anual' });
    expect(a.chamadas[0]!.url).toContain('/v1/assinatura/checkout');

    const b = cliente(json(200, { url: 'https://billing.stripe.com/p/s' }));
    expect(await b.c.portal('t')).toEqual({ ok: true, valor: 'https://billing.stripe.com/p/s' });
    expect(b.chamadas[0]!.url).toBe('https://api.exemplo.com/v1/assinatura/portal');

    const d = cliente(json(200, { assinatura: assinatura({ status: 'cancelada' }) }));
    expect(await d.c.cancelar('t')).toEqual({ ok: true, valor: assinatura({ status: 'cancelada' }) });
  });

  it('explicar manda o texto e devolve resposta e uso (a validação da resposta é de quem chama)', async () => {
    const { c, chamadas } = cliente(json(200, { resposta: { qualquer: 'coisa' }, uso: uso({ hoje: 3 }) }));
    const r = await c.explicar('t', 'Oi');
    expect(r).toEqual({ ok: true, valor: { resposta: { qualquer: 'coisa' }, uso: uso({ hoje: 3 }) } });
    expect(JSON.parse(chamadas[0]!.init.body as string)).toEqual({ texto: 'Oi' });
  });

  it('sair não exige corpo na resposta', async () => {
    const { c } = cliente(new Response(null, { status: 204 }));
    expect(await c.sair('t')).toEqual({ ok: true, valor: undefined });
  });

  it('excluir a conta usa DELETE /v1/conta com o token e sem corpo', async () => {
    const { c, chamadas } = cliente(json(200, { excluida: true }));
    expect(await c.excluir('token-de-acesso')).toEqual({ ok: true, valor: undefined });
    const { url, init } = chamadas[0]!;
    expect(url).toBe('https://api.exemplo.com/v1/conta');
    expect(init.method).toBe('DELETE');
    expect(init.body).toBeUndefined();
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer token-de-acesso');
    expect(init.redirect).toBe('error');
  });

  it('excluir só vale com a confirmação do servidor ({ excluida: true })', async () => {
    expect(await cliente(json(200, { excluida: false })).c.excluir('t')).toEqual({ ok: false, falha: { tipo: 'formato' } });
    expect(await cliente(json(200, {})).c.excluir('t')).toEqual({ ok: false, falha: { tipo: 'formato' } });
  });

  it('excluir sem token não chama a rede', async () => {
    const { c, chamadas } = cliente(json(200, { excluida: true }));
    expect(await c.excluir('')).toMatchObject({ ok: false, falha: { tipo: 'http', status: 401 } });
    expect(chamadas).toEqual([]);
  });
});

describe('ClienteServidor: falhas', () => {
  it.each([
    [400, 'codigo_invalido'],
    [401, 'nao_autenticado'],
    [404, 'sem_assinatura'],
    [502, 'erro_ia'],
    [503, 'indisponivel'],
  ])('traduz o status %i com o código %s do corpo', async (status, codigo) => {
    const { c } = cliente(json(status, erroServidor(codigo, 'Texto pronto para a tela.')));
    expect(await c.conta('t')).toEqual({ ok: false, falha: { tipo: 'http', status, codigo, mensagem: 'Texto pronto para a tela.' } });
  });

  it('limite_atingido traz plano, tipo e uso', async () => {
    const limite = { plano: 'gratis', tipo: 'dia', uso: uso({ hoje: 10 }) };
    const { c } = cliente(json(402, erroServidor('limite_atingido', 'Acabaram os pedidos de hoje.', { limite })));
    expect(await c.explicar('t', 'Oi')).toMatchObject({ ok: false, falha: { status: 402, codigo: 'limite_atingido', limite } });
  });

  it('sem corpo no formato do contrato, o código vem do status', async () => {
    const { c } = cliente(new Response('<html>Bad gateway</html>', { status: 502 }));
    expect(await c.conta('t')).toEqual({ ok: false, falha: { tipo: 'http', status: 502, codigo: 'erro_ia', mensagem: null } });
  });

  it('código que o app não conhece cai no do status', async () => {
    const { c } = cliente(json(503, erroServidor('inventado')));
    expect(await c.conta('t')).toMatchObject({ falha: { codigo: 'indisponivel' } });
  });

  it('429 traz quantos segundos esperar: o Retry-After, ou 60 se não vier', async () => {
    const com = cliente(json(429, erroServidor('muitas_tentativas'), { 'retry-after': '45' }));
    expect(await com.c.pedirCodigo('a@b.co')).toMatchObject({ falha: { codigo: 'muitas_tentativas', esperarSegundos: 45 } });
    const sem = cliente(json(429, erroServidor('muitas_tentativas')));
    expect(await sem.c.pedirCodigo('a@b.co')).toMatchObject({ falha: { esperarSegundos: 60 } });
  });

  it('corpo 2xx fora do contrato vira falha de formato', async () => {
    expect(await cliente(json(200, { sessao: { tokenAcesso: 1 } })).c.entrar('a@b.co', '123456')).toEqual({ ok: false, falha: { tipo: 'formato' } });
    expect(await cliente(new Response('não é json', { status: 200 })).c.conta('t')).toEqual({ ok: false, falha: { tipo: 'formato' } });
    const grande = cliente(new Response('x'.repeat(1_100_000), { status: 200 }));
    expect(await grande.c.conta('t')).toEqual({ ok: false, falha: { tipo: 'formato' } });
  });

  it('erro de rede e de tempo viram falhas próprias, sem exceção', async () => {
    expect(await cliente(() => Promise.reject(new TypeError('fetch failed'))).c.conta('t')).toEqual({ ok: false, falha: { tipo: 'rede' } });
    const tempo = Object.assign(new Error('x'), { name: 'TimeoutError' });
    expect(await cliente(() => Promise.reject(tempo)).c.conta('t')).toEqual({ ok: false, falha: { tipo: 'timeout' } });
  });

  it('desiste quando o servidor não responde dentro do tempo', async () => {
    const parado = (_url: string, init: RequestInit) =>
      new Promise<Response>((_res, rej) => init.signal?.addEventListener('abort', () => rej(init.signal?.reason)));
    expect(await cliente(parado).c.conta('t')).toEqual({ ok: false, falha: { tipo: 'timeout' } });
  });

  it('o tutor espera mais que as outras rotas', async () => {
    const tempos: number[] = [];
    const espia = vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
      tempos.push(ms);
      return new AbortController().signal;
    });
    await cliente(json(200, conta())).c.conta('t');
    await cliente(json(200, { resposta: {}, uso: uso() })).c.explicar('t', 'Oi');
    espia.mockRestore();
    expect(tempos).toEqual([200, 400]);
  });

  it('a mensagem do servidor nunca leva token para a tela', async () => {
    const { c } = cliente(json(400, erroServidor('entrada_invalida', 'Falhou com Bearer abcdefghijkl123456 no meio')));
    const r = await c.conta('t');
    expect(JSON.stringify(r)).not.toContain('abcdefghijkl123456');
  });
});

describe('utilitários', () => {
  it('junta base e caminho sem barra dupla', () => {
    expect(juntarUrl('https://a.com/', '/v1/x')).toBe('https://a.com/v1/x');
    expect(juntarUrl('https://a.com', '/v1/x')).toBe('https://a.com/v1/x');
  });

  it('lê o Retry-After em segundos ou em data e limita valores absurdos', () => {
    expect(lerRetryAfter('30')).toBe(30);
    expect(lerRetryAfter('0')).toBe(1);
    expect(lerRetryAfter('999999')).toBe(3600);
    expect(lerRetryAfter('lixo')).toBeNull();
    expect(lerRetryAfter(null)).toBeNull();
    expect(lerRetryAfter('Sat, 12 Dec 2026 12:00:20 GMT', Date.parse('2026-12-12T12:00:00Z'))).toBe(20);
  });

  it('códigos pelo status', () => {
    expect(codigoPeloStatus(402)).toBe('limite_atingido');
    expect(codigoPeloStatus(500)).toBe('indisponivel');
    expect(codigoPeloStatus(418)).toBe('desconhecido');
  });
});
