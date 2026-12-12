import { afterEach, describe, expect, it, vi } from 'vitest';
import { SERVIDOR_PLACEHOLDER, podeTrocarServidor, urlDoServidor, urlPermitida } from '../../src/main/conta/url';

afterEach(() => vi.restoreAllMocks());

describe('urlPermitida', () => {
  it('https vale sempre', () => {
    expect(urlPermitida('https://checkout.stripe.com/c/pay/x?y=1#z', false)?.href).toBe('https://checkout.stripe.com/c/pay/x?y=1#z');
  });

  it('http só para a própria máquina e só quando permitido', () => {
    expect(urlPermitida('http://localhost:4010/x', true)).not.toBeNull();
    expect(urlPermitida('http://127.0.0.1:4010/x', true)).not.toBeNull();
    expect(urlPermitida('http://[::1]:4010/x', true)).not.toBeNull();
    expect(urlPermitida('http://localhost:4010/x', false)).toBeNull();
    expect(urlPermitida('http://exemplo.com/x', true)).toBeNull();
    // o nome parece local, mas é outro servidor
    expect(urlPermitida('http://localhost.exemplo.com/x', true)).toBeNull();
    expect(urlPermitida('http://127.0.0.1.exemplo.com/x', true)).toBeNull();
  });

  it('recusa usuário e senha, outros protocolos e texto solto', () => {
    expect(urlPermitida('https://a:b@exemplo.com', true)).toBeNull();
    expect(urlPermitida('ftp://exemplo.com', true)).toBeNull();
    expect(urlPermitida('javascript:alert(1)', true)).toBeNull();
    expect(urlPermitida('data:text/html,oi', true)).toBeNull();
    expect(urlPermitida('', true)).toBeNull();
    expect(urlPermitida('não é endereço', true)).toBeNull();
  });
});

describe('urlDoServidor', () => {
  it('em desenvolvimento (fora do app instalado), usa INGLES_SERVIDOR_URL quando é https ou http local, sem barra no fim', () => {
    expect(urlDoServidor({ INGLES_SERVIDOR_URL: 'https://api.exemplo.com/' }, undefined, false)).toBe('https://api.exemplo.com');
    expect(urlDoServidor({ INGLES_SERVIDOR_URL: 'http://127.0.0.1:4010' }, undefined, false)).toBe('http://127.0.0.1:4010');
    expect(urlDoServidor({ INGLES_SERVIDOR_URL: 'https://api.exemplo.com/base/' }, undefined, false)).toBe('https://api.exemplo.com/base');
  });

  it('no app instalado a variável é ignorada: vale o endereço do build, com aviso no log sem o valor', () => {
    const aviso = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(urlDoServidor({ INGLES_SERVIDOR_URL: 'https://outro.exemplo.com' }, 'https://producao.exemplo.com', true)).toBe('https://producao.exemplo.com');
    expect(urlDoServidor({ INGLES_SERVIDOR_URL: 'http://127.0.0.1:4010' }, 'https://producao.exemplo.com')).toBe('https://producao.exemplo.com');
    expect(aviso).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(aviso.mock.calls)).not.toContain('outro.exemplo.com');
  });

  it('no app instalado em modo de teste (INGLES_TESTE=1, como no e2e e na fumaça) a variável vale', () => {
    expect(urlDoServidor({ INGLES_TESTE: '1', INGLES_SERVIDOR_URL: 'http://127.0.0.1:4010' }, 'https://producao.exemplo.com', true)).toBe('http://127.0.0.1:4010');
    expect(podeTrocarServidor({}, true)).toBe(false);
    expect(podeTrocarServidor({ INGLES_TESTE: '0' }, true)).toBe(false);
    expect(podeTrocarServidor({ INGLES_TESTE: '1' }, true)).toBe(true);
    expect(podeTrocarServidor({}, false)).toBe(true);
  });

  it('ignora um endereço que mandaria o token por http para fora da máquina', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(urlDoServidor({ INGLES_SERVIDOR_URL: 'http://api.exemplo.com' }, 'https://producao.exemplo.com', false)).toBe('https://producao.exemplo.com');
    expect(urlDoServidor({ INGLES_SERVIDOR_URL: 'lixo' }, 'https://producao.exemplo.com/', false)).toBe('https://producao.exemplo.com');
  });

  it('sem a variável, usa o endereço de produção (provisório até o build definir o de verdade)', () => {
    expect(urlDoServidor({})).toBe(SERVIDOR_PLACEHOLDER);
    expect(urlDoServidor({ INGLES_SERVIDOR_URL: '  ' }, 'https://p.exemplo.com')).toBe('https://p.exemplo.com');
  });
});
