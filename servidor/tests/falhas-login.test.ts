import { describe, expect, it } from 'vitest';
import type { ErroServidor } from '../src/app-compartilhado';
import { MINUTO, chamar, json, montar } from './ajudas';

const errar = (t: ReturnType<typeof montar>, email = 'a@exemplo.com', ip?: string) =>
  chamar(t.app, 'POST', '/v1/auth/entrar', { corpo: { email, codigo: '111111' }, ...(ip ? { ip } : {}) });
const acertar = (t: ReturnType<typeof montar>, email = 'a@exemplo.com') =>
  chamar(t.app, 'POST', '/v1/auth/entrar', { corpo: { email, codigo: '000000' } });

describe('código de login errado: 5 erros em 15 min bloqueiam o e-mail por 15 min', () => {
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

  it('o limite é por e-mail (sem maiúsculas nem espaços); outro e-mail não é afetado, mesmo do mesmo IP', async () => {
    const t = montar();
    for (let i = 0; i < 5; i++) await errar(t, 'a@exemplo.com', '203.0.113.7');
    expect((await errar(t, '  A@Exemplo.com ')).status).toBe(429);
    expect((await errar(t, 'b@exemplo.com', '203.0.113.7')).status).toBe(400);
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
    const guardado = JSON.stringify([...(t.banco as unknown as { falhas: Map<string, unknown> }).falhas.keys()]);
    expect(guardado).not.toContain('secreto');
    expect(guardado).toMatch(/^\["[0-9a-f]{64}"\]$/);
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
