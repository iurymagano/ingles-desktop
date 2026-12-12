import { describe, expect, it } from 'vitest';
import type { ErroServidor } from '../src/app-compartilhado';
import { HORA, MINUTO, chamar, json, montar } from './ajudas';

const errar = (t: ReturnType<typeof montar>, email = 'a@exemplo.com', ip?: string) =>
  chamar(t.app, 'POST', '/v1/auth/entrar', { corpo: { email, codigo: '111111' }, ...(ip ? { ip } : {}) });
const acertar = (t: ReturnType<typeof montar>, email = 'a@exemplo.com', ip?: string) =>
  chamar(t.app, 'POST', '/v1/auth/entrar', { corpo: { email, codigo: '000000' }, ...(ip ? { ip } : {}) });
const pedirCodigo = (t: ReturnType<typeof montar>, email = 'a@exemplo.com', ip?: string) =>
  chamar(t.app, 'POST', '/v1/auth/codigo', { corpo: { email }, ...(ip ? { ip } : {}) });
const chavesGuardadas = (t: ReturnType<typeof montar>) => [...(t.banco as unknown as { falhas: Map<string, unknown> }).falhas.keys()];

describe('código de login errado: 5 erros em 15 min bloqueiam o par e-mail + IP por 15 min (aqui sem IP conhecido)', () => {
  it('as quatro primeiras tentativas erradas dão 400; a quinta já dá 429 com Retry-After de 15 min', async () => {
    const t = montar();
    for (let i = 0; i < 4; i++) {
      const r = await errar(t);
      expect(r.status).toBe(400);
      expect((await json<ErroServidor>(r)).erro.codigo).toBe('codigo_invalido');
    }
    const quinta = await errar(t);
    expect(quinta.status).toBe(429);
    expect((await json<ErroServidor>(quinta)).erro.codigo).toBe('muitas_tentativas');
    expect(quinta.headers.get('retry-after')).toBe('900');
  });

  it('bloqueado, nem o código certo entra; o Retry-After vai diminuindo', async () => {
    const t = montar();
    for (let i = 0; i < 5; i++) await errar(t);

    t.relogio.avancar(5 * MINUTO);
    const certo = await acertar(t);
    expect(certo.status).toBe(429);
    expect(certo.headers.get('retry-after')).toBe('600');
    expect((await json<ErroServidor>(certo)).erro.mensagem).toContain('código');

    // Tentar durante o bloqueio não o estica.
    t.relogio.avancar(10 * MINUTO - 1000);
    expect((await errar(t)).status).toBe(429);
  });

  it('passados os 15 min, o código certo entra e a contagem recomeça', async () => {
    const t = montar();
    for (let i = 0; i < 5; i++) await errar(t);
    t.relogio.avancar(15 * MINUTO);
    expect((await acertar(t)).status).toBe(200);
    for (let i = 0; i < 4; i++) expect((await errar(t)).status).toBe(400);
  });

  it('acertar zera as falhas: quatro erros, um acerto e mais quatro erros não bloqueiam', async () => {
    const t = montar();
    for (let i = 0; i < 4; i++) await errar(t);
    expect((await acertar(t)).status).toBe(200);
    for (let i = 0; i < 4; i++) expect((await errar(t)).status).toBe(400);
  });

  it('erros espalhados por mais de 15 min não somam', async () => {
    const t = montar();
    for (let i = 0; i < 4; i++) await errar(t);
    t.relogio.avancar(16 * MINUTO);
    for (let i = 0; i < 4; i++) expect((await errar(t)).status).toBe(400);
    expect((await acertar(t)).status).toBe(200);
  });

  it('o e-mail conta sem maiúsculas nem espaços; outro e-mail não é afetado', async () => {
    const t = montar();
    for (let i = 0; i < 5; i++) await errar(t, 'a@exemplo.com');
    expect((await errar(t, '  A@Exemplo.com ')).status).toBe(429);
    expect((await errar(t, 'b@exemplo.com')).status).toBe(400);
    expect((await acertar(t, 'b@exemplo.com')).status).toBe(200);
  });

  it('código com formato inválido (não é palpite) e erro do próprio Auth não contam', async () => {
    const t = montar();
    for (let i = 0; i < 10; i++) {
      const r = await chamar(t.app, 'POST', '/v1/auth/entrar', { corpo: { email: 'a@exemplo.com', codigo: 'abc' } });
      expect(r.status).toBe(400);
    }
    const original = t.auth.entrar.bind(t.auth);
    t.auth.entrar = async () => {
      const { ErroApi } = await import('../src/erros');
      throw new ErroApi('indisponivel', 'fora do ar');
    };
    for (let i = 0; i < 10; i++) expect((await errar(t)).status).toBe(503);
    t.auth.entrar = original;
    expect((await acertar(t)).status).toBe(200);
  });

  it('o banco guarda só o hash do e-mail, nunca o valor', async () => {
    const t = montar();
    await errar(t, 'secreto@exemplo.com');
    const chaves = chavesGuardadas(t);
    expect(JSON.stringify(chaves)).not.toContain('secreto');
    // Sem IP: o par (e-mail sem IP) e o teto por e-mail.
    expect(chaves).toHaveLength(2);
    for (const chave of chaves) expect(chave).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('código de login errado com IP: par e-mail + IP, teto por e-mail e teto por IP', () => {
  const IP = '203.0.113.7';
  const outroIp = (i: number) => `198.51.100.${i + 1}`;
  const outroEmail = (i: number) => `pessoa${i}@exemplo.com`;

  it('par: 5 erros do mesmo e-mail e do mesmo IP bloqueiam esse par por 15 min (429, Retry-After 900, texto de alguns minutos)', async () => {
    const t = montar();
    for (let i = 0; i < 4; i++) expect((await errar(t, 'a@exemplo.com', IP)).status).toBe(400);
    const quinta = await errar(t, 'a@exemplo.com', IP);
    expect(quinta.status).toBe(429);
    expect(quinta.headers.get('retry-after')).toBe('900');
    expect((await json<ErroServidor>(quinta)).erro.mensagem).toContain('alguns minutos');

    // Bloqueado, nem o código certo entra; passados os 15 min, entra.
    const certo = await acertar(t, 'a@exemplo.com', IP);
    expect(certo.status).toBe(429);
    t.relogio.avancar(15 * MINUTO);
    expect((await acertar(t, 'a@exemplo.com', IP)).status).toBe(200);
  });

  it('par: quem erra o e-mail de outra pessoa de outro IP não trava essa pessoa no IP dela', async () => {
    const t = montar();
    for (let i = 0; i < 5; i++) await errar(t, 'a@exemplo.com', '198.51.100.99');
    // A pessoa de verdade, no IP dela, entra normalmente (e erra sem ser bloqueada).
    expect((await errar(t, 'a@exemplo.com', IP)).status).toBe(400);
    expect((await acertar(t, 'a@exemplo.com', IP)).status).toBe(200);
    // O IP do atacante segue bloqueado para esse e-mail.
    expect((await acertar(t, 'a@exemplo.com', '198.51.100.99')).status).toBe(429);
  });

  it('par: o mesmo IP com outro e-mail não é afetado pelo bloqueio do par', async () => {
    const t = montar();
    for (let i = 0; i < 5; i++) await errar(t, 'a@exemplo.com', IP);
    expect((await errar(t, 'b@exemplo.com', IP)).status).toBe(400);
    expect((await acertar(t, 'b@exemplo.com', IP)).status).toBe(200);
  });

  it('par: erros espalhados por mais de 15 min não somam; acertar zera o par', async () => {
    const t = montar();
    for (let i = 0; i < 4; i++) await errar(t, 'a@exemplo.com', IP);
    t.relogio.avancar(16 * MINUTO);
    for (let i = 0; i < 4; i++) expect((await errar(t, 'a@exemplo.com', IP)).status).toBe(400);
    expect((await acertar(t, 'a@exemplo.com', IP)).status).toBe(200);
    for (let i = 0; i < 4; i++) expect((await errar(t, 'a@exemplo.com', IP)).status).toBe(400);
  });

  it('teto por e-mail: 30 erros em 1 h, de IPs diferentes, bloqueiam o e-mail por 1 h (429, Retry-After 3600, texto de uma hora)', async () => {
    const t = montar();
    for (let i = 0; i < 29; i++) expect((await errar(t, 'a@exemplo.com', outroIp(i))).status).toBe(400);
    const trinta = await errar(t, 'a@exemplo.com', outroIp(29));
    expect(trinta.status).toBe(429);
    expect(trinta.headers.get('retry-after')).toBe('3600');
    expect((await json<ErroServidor>(trinta)).erro.mensagem).toContain('uma hora');

    // De um IP novo, nem o código certo entra.
    const certo = await acertar(t, 'a@exemplo.com', '192.0.2.50');
    expect(certo.status).toBe(429);
    expect(certo.headers.get('retry-after')).toBe('3600');
    // Passada 1 h, volta.
    t.relogio.avancar(HORA);
    expect((await acertar(t, 'a@exemplo.com', '192.0.2.50')).status).toBe(200);
  });

  it('teto por e-mail: 29 erros não bloqueiam, e erros espalhados por mais de 1 h não somam', async () => {
    const t = montar();
    for (let i = 0; i < 29; i++) await errar(t, 'a@exemplo.com', outroIp(i));
    expect((await acertar(t, 'a@exemplo.com', '192.0.2.50')).status).toBe(200);

    const t2 = montar();
    for (let i = 0; i < 29; i++) await errar(t2, 'a@exemplo.com', outroIp(i));
    t2.relogio.avancar(HORA + MINUTO);
    for (let i = 0; i < 29; i++) expect((await errar(t2, 'a@exemplo.com', outroIp(i))).status).toBe(400);
  });

  it('teto por IP: 20 erros em 1 h, somando e-mails diferentes, bloqueiam o IP por 1 h', async () => {
    const t = montar();
    for (let i = 0; i < 19; i++) expect((await errar(t, outroEmail(i), IP)).status).toBe(400);
    const vinte = await errar(t, outroEmail(19), IP);
    expect(vinte.status).toBe(429);
    expect(vinte.headers.get('retry-after')).toBe('3600');
    expect((await json<ErroServidor>(vinte)).erro.mensagem).toContain('uma hora');

    // Do IP bloqueado nem um e-mail novo, com o código certo, entra; de outro IP entra.
    expect((await acertar(t, 'novo@exemplo.com', IP)).status).toBe(429);
    expect((await acertar(t, 'novo@exemplo.com', '192.0.2.50')).status).toBe(200);
    t.relogio.avancar(HORA);
    expect((await acertar(t, 'novo@exemplo.com', IP)).status).toBe(200);
  });

  it('teto por IP: 19 erros não bloqueiam, e erros espalhados por mais de 1 h não somam', async () => {
    const t = montar();
    for (let i = 0; i < 19; i++) await errar(t, outroEmail(i), IP);
    expect((await acertar(t, 'novo@exemplo.com', IP)).status).toBe(200);

    const t2 = montar();
    for (let i = 0; i < 19; i++) await errar(t2, outroEmail(i), IP);
    t2.relogio.avancar(HORA + MINUTO);
    for (let i = 0; i < 19; i++) expect((await errar(t2, outroEmail(i), IP)).status).toBe(400);
  });

  it('acertar zera só o par: o teto por IP segue contando os erros de antes', async () => {
    const t = montar();
    for (let i = 0; i < 4; i++) await errar(t, 'a@exemplo.com', IP);
    expect((await acertar(t, 'a@exemplo.com', IP)).status).toBe(200);
    // Par zerado: mais 4 erros do mesmo par não bloqueiam (total do IP: 8).
    for (let i = 0; i < 4; i++) expect((await errar(t, 'a@exemplo.com', IP)).status).toBe(400);
    // Faltam 12 para os 20 do IP; com e-mails novos só o teto por IP pode bloquear.
    for (let i = 0; i < 11; i++) expect((await errar(t, outroEmail(i), IP)).status).toBe(400);
    expect((await errar(t, outroEmail(11), IP)).status).toBe(429);
  });

  it('sem IP conhecido o teto por IP não se aplica (só o par e o teto por e-mail)', async () => {
    const t = montar();
    for (let i = 0; i < 25; i++) expect((await errar(t, outroEmail(i))).status).toBe(400);
  });

  it('o bloqueio do /entrar por IP não mexe em /renovar (limite próprio)', async () => {
    const t = montar();
    const login = await json<{ sessao: { tokenRenovacao: string } }>(await acertar(t, 'a@exemplo.com', '192.0.2.50'));
    for (let i = 0; i < 20; i++) await errar(t, outroEmail(i), IP);
    expect((await acertar(t, 'novo@exemplo.com', IP)).status).toBe(429);
    const renovada = await chamar(t.app, 'POST', '/v1/auth/renovar', { corpo: { tokenRenovacao: login.sessao.tokenRenovacao }, ip: IP });
    expect(renovada.status).toBe(200);
  });

  it('o banco guarda só hashes: nem o e-mail nem o IP aparecem nas três chaves', async () => {
    const t = montar();
    await errar(t, 'secreto@exemplo.com', IP);
    const chaves = chavesGuardadas(t);
    expect(chaves).toHaveLength(3);
    expect(JSON.stringify(chaves)).not.toContain('secreto');
    expect(JSON.stringify(chaves)).not.toContain(IP);
    for (const chave of chaves) expect(chave).toMatch(/^[0-9a-f]{64}$/);
  });

  describe('pedir um código novo (aceito) zera a contagem do par e-mail + IP', () => {
    it('quatro erros, código novo e mais quatro erros: nada bloqueia (sem o pedido, o quinto erro bloquearia)', async () => {
      const t = montar();
      for (let i = 0; i < 4; i++) await errar(t, 'a@exemplo.com', IP);
      expect((await pedirCodigo(t, 'a@exemplo.com', IP)).status).toBe(200);
      for (let i = 0; i < 4; i++) expect((await errar(t, 'a@exemplo.com', IP)).status).toBe(400);
    });

    it('par já bloqueado: o pedido aceito libera o par e o código novo entra', async () => {
      const t = montar();
      for (let i = 0; i < 5; i++) await errar(t, 'a@exemplo.com', IP);
      expect((await acertar(t, 'a@exemplo.com', IP)).status).toBe(429);
      expect((await pedirCodigo(t, 'a@exemplo.com', IP)).status).toBe(200);
      expect((await acertar(t, 'a@exemplo.com', IP)).status).toBe(200);
    });

    it('pedido recusado pelo limite de códigos não zera nada', async () => {
      const t = montar();
      expect((await pedirCodigo(t, 'a@exemplo.com', IP)).status).toBe(200);
      for (let i = 0; i < 4; i++) await errar(t, 'a@exemplo.com', IP);
      expect((await pedirCodigo(t, 'a@exemplo.com', IP)).status).toBe(429); // 1 por minuto
      expect((await errar(t, 'a@exemplo.com', IP)).status).toBe(429);
    });

    it('pedido de outro IP ou de outro e-mail não zera o par', async () => {
      const t = montar();
      for (let i = 0; i < 4; i++) await errar(t, 'a@exemplo.com', IP);
      expect((await pedirCodigo(t, 'a@exemplo.com', '192.0.2.50')).status).toBe(200);
      expect((await pedirCodigo(t, 'b@exemplo.com', IP)).status).toBe(200);
      expect((await errar(t, 'a@exemplo.com', IP)).status).toBe(429);
    });

    it('não zera o teto por IP', async () => {
      const t = montar();
      for (let i = 0; i < 19; i++) await errar(t, outroEmail(i), IP);
      expect((await pedirCodigo(t, outroEmail(0), IP)).status).toBe(200);
      expect((await errar(t, outroEmail(19), IP)).status).toBe(429);
    });

    it('não zera o teto por e-mail', async () => {
      const t = montar();
      for (let i = 0; i < 29; i++) await errar(t, 'a@exemplo.com', outroIp(i));
      expect((await pedirCodigo(t, 'a@exemplo.com', '192.0.2.50')).status).toBe(200);
      expect((await errar(t, 'a@exemplo.com', outroIp(29))).status).toBe(429);
    });

    it('sem IP conhecido, o pedido zera o par "e-mail sem IP"', async () => {
      const t = montar();
      for (let i = 0; i < 4; i++) await errar(t);
      expect((await pedirCodigo(t)).status).toBe(200);
      for (let i = 0; i < 4; i++) expect((await errar(t)).status).toBe(400);
    });
  });
});

describe('renovar sessão com token inválido: 10 erros em 15 min bloqueiam o IP por 15 min', () => {
  const renovar = (t: ReturnType<typeof montar>, token: string, ip = '203.0.113.7') =>
    chamar(t.app, 'POST', '/v1/auth/renovar', { corpo: { tokenRenovacao: token }, ip });

  it('a décima tentativa com token inválido dá 429 com Retry-After; as nove primeiras dão 401', async () => {
    const t = montar();
    for (let i = 0; i < 9; i++) expect((await renovar(t, `invalido-${i}`)).status).toBe(401);
    const decima = await renovar(t, 'invalido-9');
    expect(decima.status).toBe(429);
    expect((await json<ErroServidor>(decima)).erro.codigo).toBe('muitas_tentativas');
    expect(decima.headers.get('retry-after')).toBe('900');
  });

  it('IP bloqueado não renova nem com token bom; outro IP não é afetado; passado o prazo volta', async () => {
    const t = montar();
    const login = await json<{ sessao: { tokenRenovacao: string } }>(await acertar(t));
    for (let i = 0; i < 10; i++) await renovar(t, `invalido-${i}`);

    expect((await renovar(t, login.sessao.tokenRenovacao)).status).toBe(429);
    t.relogio.avancar(15 * MINUTO);
    // O token bom ainda vale: o bloqueio não o gastou.
    expect((await renovar(t, login.sessao.tokenRenovacao, '203.0.113.8')).status).toBe(200);
  });

  it('IP bloqueado volta a renovar depois dos 15 min', async () => {
    const t = montar();
    const login = await json<{ sessao: { tokenRenovacao: string } }>(await acertar(t));
    for (let i = 0; i < 10; i++) await renovar(t, `invalido-${i}`);
    t.relogio.avancar(15 * MINUTO);
    expect((await renovar(t, login.sessao.tokenRenovacao)).status).toBe(200);
  });

  it('renovações boas não contam: dá para renovar várias vezes seguidas', async () => {
    const t = montar();
    let token = (await json<{ sessao: { tokenRenovacao: string } }>(await acertar(t))).sessao.tokenRenovacao;
    for (let i = 0; i < 15; i++) {
      const r = await renovar(t, token);
      expect(r.status).toBe(200);
      token = (await json<{ sessao: { tokenRenovacao: string } }>(r)).sessao.tokenRenovacao;
    }
  });

  it('o banco guarda só o hash do IP, nunca o valor', async () => {
    const t = montar();
    await renovar(t, 'invalido', '203.0.113.7');
    const guardado = JSON.stringify([...(t.banco as unknown as { falhas: Map<string, unknown> }).falhas.keys()]);
    expect(guardado).not.toContain('203.0.113.7');
  });
});
