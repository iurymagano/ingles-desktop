import { describe, expect, it } from 'vitest';
import type { ErroServidor } from '../src/app-compartilhado';
import { HORA, MINUTO, chamar, entrar, json, montar } from './ajudas';

const pedir = (t: ReturnType<typeof montar>, email: string, ip?: string) =>
  chamar(t.app, 'POST', '/v1/auth/codigo', { corpo: { email }, ...(ip ? { ip } : {}) });

describe('pedido de código de login: 1 por minuto e 5 por hora, por e-mail e por IP', () => {
  it('o segundo pedido do mesmo e-mail em um minuto dá 429 com Retry-After em segundos', async () => {
    const t = montar();
    expect((await pedir(t, 'a@exemplo.com')).status).toBe(200);

    t.relogio.avancar(20_000);
    const r = await pedir(t, 'a@exemplo.com');
    expect(r.status).toBe(429);
    expect((await json<ErroServidor>(r)).erro.codigo).toBe('muitas_tentativas');
    expect(r.headers.get('retry-after')).toBe('40');

    t.relogio.avancar(40_000);
    expect((await pedir(t, 'a@exemplo.com')).status).toBe(200);
  });

  it('o e-mail é comparado sem maiúsculas nem espaços', async () => {
    const t = montar();
    await pedir(t, 'pessoa@exemplo.com');
    expect((await pedir(t, '  PESSOA@Exemplo.com ')).status).toBe(429);
  });

  it('o sexto pedido na mesma hora dá 429 e o Retry-After diz quando o mais antigo sai da janela', async () => {
    const t = montar();
    for (let i = 0; i < 5; i++) {
      expect((await pedir(t, 'a@exemplo.com')).status).toBe(200);
      t.relogio.avancar(MINUTO + 1000);
    }
    // 5 pedidos feitos nos primeiros ~5 minutos; o próximo ainda cai na mesma hora.
    const r = await pedir(t, 'a@exemplo.com');
    expect(r.status).toBe(429);
    const espera = Number(r.headers.get('retry-after'));
    expect(Number.isInteger(espera)).toBe(true);
    // O primeiro pedido foi há 5 min e 5 s: faltam cerca de 55 min.
    expect(espera).toBeGreaterThan(50 * 60);
    expect(espera).toBeLessThanOrEqual(HORA / 1000);
    expect((await json<ErroServidor>(r)).erro.mensagem).toContain('hora');

    t.relogio.avancar(espera * 1000);
    expect((await pedir(t, 'a@exemplo.com')).status).toBe(200);
  });

  it('o limite também vale por IP: e-mails diferentes do mesmo IP esbarram no limite', async () => {
    const t = montar();
    expect((await pedir(t, 'um@exemplo.com', '203.0.113.7')).status).toBe(200);
    const r = await pedir(t, 'dois@exemplo.com', '203.0.113.7');
    expect(r.status).toBe(429);
    expect(r.headers.get('retry-after')).toBe('60');
    // Outro IP não é afetado.
    expect((await pedir(t, 'tres@exemplo.com', '203.0.113.8')).status).toBe(200);
  });

  it('fora da Vercel, cabeçalhos de IP forjados são ignorados: vale o IP da conexão', async () => {
    const t = montar();
    const forjado = (email: string, cabecalho: string, valor: string) =>
      chamar(t.app, 'POST', '/v1/auth/codigo', { corpo: { email }, ip: '203.0.113.7', cabecalhos: { [cabecalho]: valor } });
    expect((await forjado('um@exemplo.com', 'x-vercel-forwarded-for', '198.51.100.1')).status).toBe(200);
    // Mesma conexão, cabeçalhos "novos" a cada pedido: o limite por IP segue valendo.
    expect((await forjado('dois@exemplo.com', 'x-vercel-forwarded-for', '198.51.100.2')).status).toBe(429);
    expect((await forjado('tres@exemplo.com', 'x-real-ip', '198.51.100.3')).status).toBe(429);
    expect((await forjado('quatro@exemplo.com', 'x-forwarded-for', '198.51.100.4')).status).toBe(429);
  });

  it('na Vercel, vale o cabeçalho que ela põe (x-vercel-forwarded-for ou x-real-ip), não o da conexão', async () => {
    const t = montar({ confiarEmCabecalhosDeIp: true });
    const pedirCom = (email: string, cabecalhos: Record<string, string>) =>
      chamar(t.app, 'POST', '/v1/auth/codigo', { corpo: { email }, ip: '10.0.0.1', cabecalhos });
    expect((await pedirCom('um@exemplo.com', { 'x-vercel-forwarded-for': '203.0.113.7, 10.0.0.1' })).status).toBe(200);
    // Outro cliente atrás do mesmo proxy (mesma conexão 10.0.0.1): não é barrado.
    expect((await pedirCom('dois@exemplo.com', { 'x-vercel-forwarded-for': '203.0.113.8' })).status).toBe(200);
    expect((await pedirCom('tres@exemplo.com', { 'x-real-ip': '203.0.113.9' })).status).toBe(200);
    // O mesmo cliente, de novo, com outro e-mail: barrado pelo IP.
    expect((await pedirCom('quatro@exemplo.com', { 'x-vercel-forwarded-for': '203.0.113.7' })).status).toBe(429);
    // x-forwarded-for não entra na conta, nem na Vercel.
    expect((await pedirCom('cinco@exemplo.com', { 'x-forwarded-for': '203.0.113.7' })).status).toBe(200);
  });

  it('o banco só guarda hashes de e-mail e IP, nunca os valores', async () => {
    const t = montar();
    await pedir(t, 'secreto@exemplo.com', '203.0.113.7');
    const guardado = JSON.stringify([...(t.banco as unknown as { tentativas: Map<string, number[]> }).tentativas.keys()]);
    expect(guardado).not.toContain('secreto');
    expect(guardado).not.toContain('203.0.113.7');
  });

  it('todo 429 manda Retry-After (inclusive se o limite vier do Auth real)', async () => {
    const t = montar();
    t.auth.enviarCodigo = async () => {
      const { ErroApi } = await import('../src/erros');
      throw new ErroApi('muitas_tentativas', 'Muitos pedidos de código. Espere um pouco.');
    };
    const r = await pedir(t, 'a@exemplo.com');
    expect(r.status).toBe(429);
    expect(Number(r.headers.get('retry-after'))).toBeGreaterThanOrEqual(1);
  });
});

describe('CORS fechado', () => {
  it('nenhuma resposta traz cabeçalho de CORS, e o pré-voo (OPTIONS) não é atendido', async () => {
    const t = montar();
    const { sessao } = await entrar(t.app);
    const origem = { origin: 'https://site-malicioso.example', 'access-control-request-method': 'POST' };

    for (const [metodo, caminho] of [
      ['GET', '/v1/saude'],
      ['GET', '/v1/conta'],
      ['POST', '/v1/auth/codigo'],
      ['OPTIONS', '/v1/conta'],
      ['OPTIONS', '/v1/tutor/explicar'],
    ] as const) {
      const r = await chamar(t.app, metodo, caminho, { cabecalhos: origem, token: sessao.tokenAcesso });
      const cabecalhos = [...r.headers.keys()].filter((k) => k.startsWith('access-control-'));
      expect(cabecalhos, `${metodo} ${caminho}`).toEqual([]);
    }
    expect((await chamar(t.app, 'OPTIONS', '/v1/conta', { cabecalhos: origem })).status).toBe(404);
  });

  it('as respostas não ficam em cache e têm os cabeçalhos de segurança', async () => {
    const t = montar();
    const r = await chamar(t.app, 'GET', '/v1/saude');
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(r.headers.get('x-content-type-options')).toBe('nosniff');
  });
});

describe('corpo e rotas', () => {
  it('corpo acima de 64 KB nas rotas /v1 dá 400; rota desconhecida dá 404 no formato de erro', async () => {
    const t = montar();
    const grande = await chamar(t.app, 'POST', '/v1/auth/codigo', { corpoCru: JSON.stringify({ email: 'a@b.com', lixo: 'x'.repeat(70_000) }), cabecalhos: { 'content-type': 'application/json' } });
    expect(grande.status).toBe(400);
    const nada = await chamar(t.app, 'GET', '/v1/nao-existe');
    expect(nada.status).toBe(404);
    expect((await json<ErroServidor>(nada)).erro.codigo).toBe('entrada_invalida');
  });

  it('rotas protegidas sem login dão 401 em português', async () => {
    const t = montar();
    for (const [metodo, caminho] of [
      ['GET', '/v1/conta'],
      ['POST', '/v1/tutor/explicar'],
      ['POST', '/v1/tutor/conversar'],
      ['POST', '/v1/tutor/corrigir'],
      ['POST', '/v1/assinatura/checkout'],
      ['POST', '/v1/assinatura/portal'],
      ['POST', '/v1/assinatura/cancelar'],
      ['POST', '/v1/auth/sair'],
    ] as const) {
      const r = await chamar(t.app, metodo, caminho, metodo === 'GET' ? {} : { corpo: {} });
      expect(r.status, `${metodo} ${caminho}`).toBe(401);
      expect((await json<ErroServidor>(r)).erro.codigo).toBe('nao_autenticado');
    }
  });
});

describe('privacidade nos logs', () => {
  it('o texto enviado ao tutor, o e-mail, o token e a chave nunca aparecem nos logs', async () => {
    const t = montar();
    const email = 'maria.secreta@exemplo.com';
    await pedir(t, email, '198.51.100.20');
    const { sessao } = await entrar(t.app, email);
    const frase = 'Minha frase muito particular sobre o meu médico';
    await chamar(t.app, 'POST', '/v1/tutor/explicar', { token: sessao.tokenAcesso, corpo: { texto: frase } });
    await chamar(t.app, 'POST', '/v1/tutor/corrigir', { token: sessao.tokenAcesso, corpo: { texto: frase } });
    await chamar(t.app, 'POST', '/v1/tutor/explicar', { token: sessao.tokenAcesso, corpo: { texto: '!erro-rede ' + frase } });
    await chamar(t.app, 'POST', '/v1/auth/entrar', { corpo: { email, codigo: '999999' } });
    await chamar(t.app, 'GET', '/v1/conta', { token: 'token-invalido-123456' });

    const tudo = t.linhasDeLog.join('\n');
    expect(tudo.length).toBeGreaterThan(0);
    for (const proibido of [frase, 'particular', 'maria.secreta', email, sessao.tokenAcesso, sessao.tokenRenovacao, '198.51.100.20', 'token-invalido-123456']) {
      expect(tudo, proibido).not.toContain(proibido);
    }
    expect(t.linhasDeLog.some((l) => l.includes('"evento":"requisicao"'))).toBe(true);
  });
});
