import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { construir } from '../scripts/build-vercel';

/**
 * Empacota de verdade (esbuild) e carrega a função gerada, como a Vercel faz: vale para conferir que
 * os imports de ../src entram no pacote e que a função sobe sem o node_modules de fora.
 */
let pasta: string;
let arquivo: string;
let servidor: Server | undefined;

beforeAll(async () => {
  pasta = await mkdtemp(join(tmpdir(), 'ingles-vercel-'));
  arquivo = await construir(join(pasta, 'output'));
}, 60_000);

afterAll(async () => {
  servidor?.close();
  await rm(pasta, { recursive: true, force: true });
});

async function subir(env: Record<string, string>, versao: string): Promise<string> {
  for (const [k, v] of Object.entries(env)) process.env[k] = v;
  const modulo = (await import(`${pathToFileURL(arquivo).href}?v=${versao}`)) as { default: Parameters<typeof createServer>[1] };
  servidor?.close();
  servidor = createServer(modulo.default);
  await new Promise<void>((ok) => servidor!.listen(0, '127.0.0.1', ok));
  const endereco = servidor.address();
  return `http://127.0.0.1:${typeof endereco === 'object' && endereco ? endereco.port : 0}`;
}

describe('pacote da Vercel', () => {
  it('gera a saída no formato Build Output API v3', async () => {
    const config = JSON.parse(await readFile(join(pasta, 'output', 'config.json'), 'utf8')) as { version: number; routes: unknown[] };
    expect(config.version).toBe(3);
    const vc = JSON.parse(await readFile(join(pasta, 'output', 'functions', 'api.func', '.vc-config.json'), 'utf8')) as Record<string, unknown>;
    expect(vc).toMatchObject({ runtime: 'nodejs22.x', handler: 'index.mjs', launcherType: 'Nodejs' });
  });

  it('o pacote não depende de nada fora dele: nenhum import de ../src sobrou', async () => {
    const codigo = await readFile(arquivo, 'utf8');
    expect(codigo).not.toMatch(/from\s+["'][^"']*\.\.\/src/);
    expect(codigo).not.toMatch(/from\s+["'](?:zod|@anthropic-ai\/sdk|hono|stripe)["']/);
  });

  it('sem as variáveis de ambiente responde 503 em português e não vaza valores', async () => {
    for (const nome of ['ANTHROPIC_API_KEY', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_ANON_KEY', 'STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'STRIPE_PRODUTO_PRO', 'STRIPE_PRODUTO_FLUENTE', 'URL_PUBLICA', 'ANTIABUSO_SEGREDO']) {
      delete process.env[nome];
    }
    const base = await subir({}, 'sem-config');
    const r = await fetch(`${base}/v1/saude`);
    expect(r.status).toBe(503);
    expect(await r.json()).toMatchObject({ erro: { codigo: 'indisponivel' } });
  });

  it('com as variáveis, sobe e atende pela função (saúde, 401 sem login, 404 em rota que não existe)', async () => {
    const base = await subir(
      {
        ANTHROPIC_API_KEY: 'sk-ant-nao-e-chave-real',
        SUPABASE_URL: 'http://127.0.0.1:1',
        SUPABASE_SERVICE_ROLE_KEY: 'chave-de-servico-de-teste',
        SUPABASE_ANON_KEY: 'chave-anonima-de-teste',
        STRIPE_SECRET_KEY: 'sk_test_nao_e_chave_real',
        STRIPE_WEBHOOK_SECRET: 'whsec_segredo_de_teste',
        STRIPE_PRODUTO_PRO: 'prod_pro_de_teste',
        STRIPE_PRODUTO_FLUENTE: 'prod_fluente_de_teste',
        URL_PUBLICA: 'https://ingles.exemplo.test',
        ANTIABUSO_SEGREDO: 'segredo-antiabuso-de-teste',
      },
      'com-config',
    );
    expect(await (await fetch(`${base}/v1/saude`)).json()).toEqual({ ok: true, versao: 'v1' });
    expect((await fetch(`${base}/v1/conta`)).status).toBe(401);
    expect((await fetch(`${base}/v1/nao-existe`)).status).toBe(404);
    // O webhook sem assinatura é recusado antes de qualquer acesso a banco ou Stripe.
    const aviso = await fetch(`${base}/v1/webhooks/pagamento`, { method: 'POST', body: '{}' });
    expect(aviso.status).toBe(400);
  });
});
