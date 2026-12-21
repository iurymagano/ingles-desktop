import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import type { EstadoConta } from '../../src/shared/conta';
import { abrirApp, type Ganchos, type Sessao } from './app';
import { CODIGO_CERTO, iniciarServidorFalso, type ServidorFalso } from './servidor-falso';

// A conta de ponta a ponta pela ponte do app (preload -> IPC -> main -> servidor falso em 127.0.0.1).
// As telas (Preferências e chat) têm o seu próprio spec.

let servidor: ServidorFalso;
let s: Sessao;

async function abrir(op: Parameters<typeof iniciarServidorFalso>[0] = {}, extra: Record<string, string> = {}): Promise<void> {
  servidor = await iniciarServidorFalso(op);
  // INGLES_TUTOR vazio: sem o tutor falso, o pedido passa pelo servidor quando há login.
  s = await abrirApp({ INGLES_SERVIDOR_URL: servidor.url, INGLES_TUTOR: '', ...extra });
}

test.afterEach(async () => {
  await s?.encerrar();
  await servidor?.fechar();
});

/** Chama `ingles.<grupo>.<metodo>(...args)` na janela do chat, como a tela faria. */
function ponte<T = unknown>(caminho: string, ...args: unknown[]): Promise<T> {
  return s.chat.evaluate(
    ([c, a]) => {
      const [grupo, metodo] = (c as string).split('.') as [string, string];
      const api = (globalThis as unknown as { ingles: Record<string, Record<string, (...x: unknown[]) => Promise<unknown>>> }).ingles;
      return api[grupo]![metodo]!(...(a as unknown[]));
    },
    [caminho, args] as const,
  ) as Promise<T>;
}

const gancho = <T>(fn: (g: Ganchos) => T): Promise<T> =>
  s.app.evaluate((_, f) => (new Function('g', `return (${f})(g)`) as (g: unknown) => unknown)((globalThis as unknown as { __ingles: unknown }).__ingles), fn.toString()) as Promise<T>;

function arquivosDe(dir: string): string[] {
  return readdirSync(dir).flatMap((nome) => {
    const caminho = join(dir, nome);
    return statSync(caminho).isDirectory() ? arquivosDe(caminho) : [caminho];
  });
}

async function entrar(): Promise<void> {
  await ponte('conta.pedirCodigo', 'ana@exemplo.com');
  const r = await ponte<{ ok: boolean }>('conta.entrar', 'ana@exemplo.com', CODIGO_CERTO);
  expect(r.ok).toBe(true);
}

test('entrar com o código, ver o plano, estourar o limite, assinar e sair', async () => {
  await abrir({ limiteDia: 2 });

  expect(await ponte<EstadoConta>('conta.obter')).toMatchObject({ modo: 'sem-conta', logada: false, conta: null });

  // Código errado: a mensagem vem do servidor e a pessoa continua fora.
  await ponte('conta.pedirCodigo', 'ana@exemplo.com');
  expect(await ponte('conta.entrar', 'ana@exemplo.com', '000000')).toMatchObject({ ok: false, erro: { codigo: 'codigo-invalido', mensagem: expect.stringContaining('Código errado') } });
  expect(await ponte<EstadoConta>('conta.obter')).toMatchObject({ logada: false });

  // Código certo.
  expect(await ponte('conta.entrar', 'ana@exemplo.com', CODIGO_CERTO)).toMatchObject({ ok: true });
  const estado = await ponte<EstadoConta>('conta.obter');
  expect(estado).toMatchObject({ modo: 'conta', logada: true, email: 'ana@exemplo.com', conta: { plano: 'gratis', uso: { hoje: 0, limiteDia: 2 } } });
  expect(JSON.stringify(estado)).not.toMatch(/acesso-falso|renovacao-falsa/); // a tela nunca recebe token

  // O tutor passa pelo servidor e o uso sobe a cada resposta.
  expect(await ponte('tutor.perguntar', 'Could I have the check, please?')).toMatchObject({ ok: true });
  expect(await ponte('tutor.perguntar', 'Nice to meet you')).toMatchObject({ ok: true });
  expect((await ponte<EstadoConta>('conta.obter')).conta?.uso.hoje).toBe(2);

  // O terceiro estoura o limite do dia.
  expect(await ponte('tutor.perguntar', 'Hello again')).toMatchObject({
    ok: false,
    erro: { codigo: 'limite-atingido', tentarDeNovo: false, limite: { plano: 'gratis', tipo: 'dia', uso: { hoje: 2, limiteDia: 2 } } },
  });

  // Assinar abre o checkout no navegador (aqui só registra o endereço).
  expect(await ponte('conta.assinar', 'fluente', 'anual')).toEqual({ ok: true });
  expect(await gancho((g) => g.conta.urlsAbertas)).toEqual([`${servidor.url}/pagar?plano=fluente&ciclo=anual`]);
  const pedido = servidor.chamadas.find((c) => c.caminho === '/v1/assinatura/checkout');
  expect(pedido?.corpo).toEqual({ plano: 'fluente', ciclo: 'anual' });
  expect(pedido?.token).toMatch(/^acesso-falso-/);
  expect((await ponte<EstadoConta>('conta.obter')).aguardandoPagamento).toBe(true);

  // Os tokens não aparecem soltos em nenhum arquivo do app.
  const renovacao = await gancho((g) => g.config.lerSessaoConta()?.tokenRenovacao ?? '');
  expect(renovacao).toMatch(/^renovacao-falsa-/);
  for (const arquivo of arquivosDe(s.dados)) expect(readFileSync(arquivo).toString('latin1')).not.toContain(renovacao);

  // Sair: a tela fica sem conta, o servidor é avisado e o cofre esvazia.
  expect(await ponte<EstadoConta>('conta.sair')).toMatchObject({ logada: false, modo: 'sem-conta', conta: null });
  expect(servidor.chamadas.some((c) => c.caminho === '/v1/auth/sair')).toBe(true);
  expect(await gancho((g) => g.config.lerSessaoConta())).toBeNull();
  // Sem conta, o tutor pede para entrar.
  expect(await ponte('tutor.perguntar', 'Hello again')).toMatchObject({ ok: false, erro: { codigo: 'precisa-entrar' } });
});

test('depois de pagar, voltar ao app mostra o plano novo; gerenciar abre o portal; cancelar diz até quando vale', async () => {
  await abrir();
  await entrar();
  expect(await ponte('conta.gerenciar')).toMatchObject({ ok: false, erro: { codigo: 'sem-assinatura' } });

  await ponte('conta.assinar', 'pro', 'mensal');
  servidor.confirmarPagamento('pro', 'mensal');
  const atualizado = await ponte<EstadoConta>('conta.atualizar');
  expect(atualizado.conta).toMatchObject({ plano: 'pro', assinatura: { status: 'ativa', plano: 'pro', ciclo: 'mensal' } });

  expect(await ponte('conta.gerenciar')).toEqual({ ok: true });
  expect(await gancho((g) => g.conta.urlsAbertas)).toContain(`${servidor.url}/portal`);

  const cancelou = await ponte<{ ok: true; estado: EstadoConta; aviso: string }>('conta.cancelar');
  expect(cancelou.ok).toBe(true);
  expect(cancelou.aviso).toBe('Assinatura cancelada. Você continua no plano Pro até 12 de janeiro de 2099.');
  expect(cancelou.estado.conta?.assinatura).toMatchObject({ status: 'cancelada', ateEm: '2099-01-12T12:00:00.000Z' });
  expect(cancelou.estado.conta?.plano).toBe('pro'); // o acesso continua até a data
});

test('excluir a conta: o servidor apaga, o cofre esvazia e o tutor volta a pedir para entrar', async () => {
  await abrir();
  await entrar();
  await ponte('conta.assinar', 'pro', 'mensal');
  servidor.confirmarPagamento('pro', 'mensal');
  await ponte('conta.atualizar');
  expect(await gancho((g) => g.config.lerSessaoConta() !== null)).toBe(true);

  const r = await ponte<{ ok: boolean; estado: EstadoConta }>('conta.excluir');
  expect(r).toMatchObject({ ok: true, estado: { logada: false, modo: 'sem-conta', conta: null, email: null, aguardandoPagamento: false } });

  // DELETE /v1/conta com o token de acesso, e nenhum "sair" depois (a conta já não existe).
  const pedido = servidor.chamadas.find((c) => c.metodo === 'DELETE');
  expect(pedido).toMatchObject({ caminho: '/v1/conta' });
  expect(pedido?.token).toMatch(/^acesso-falso-/);
  expect(servidor.contaExcluida()).toBe(true);
  expect(servidor.chamadas.some((c) => c.caminho === '/v1/auth/sair')).toBe(false);

  // A sessão saiu do cofre e do disco; o estado volta para "precisa entrar".
  expect(await gancho((g) => g.config.lerSessaoConta())).toBeNull();
  expect(await ponte<EstadoConta>('conta.obter')).toMatchObject({ logada: false, modo: 'sem-conta' });
  expect(await ponte('tutor.perguntar', 'Hello again')).toMatchObject({ ok: false, erro: { codigo: 'precisa-entrar' } });
});

test('excluir a conta com o servidor fora do ar: continua logada e dá para tentar de novo', async () => {
  await abrir();
  await entrar();
  servidor.falharExclusao(503);
  expect(await ponte('conta.excluir')).toMatchObject({ ok: false, erro: { codigo: 'indisponivel', tentarDeNovo: true } });
  expect(servidor.contaExcluida()).toBe(false);
  expect(await ponte<EstadoConta>('conta.obter')).toMatchObject({ logada: true, modo: 'conta' });
  expect(await gancho((g) => g.config.lerSessaoConta() !== null)).toBe(true);

  servidor.falharExclusao(null);
  expect(await ponte('conta.excluir')).toMatchObject({ ok: true });
  expect(servidor.contaExcluida()).toBe(true);
  expect(await ponte<EstadoConta>('conta.obter')).toMatchObject({ logada: false });
});

test('excluir a conta sem estar logada não vai ao servidor', async () => {
  await abrir();
  expect(await ponte('conta.excluir')).toMatchObject({ ok: false, erro: { codigo: 'nao-logada' } });
  expect(servidor.chamadas).toEqual([]);
});

test('token de acesso vencido: o app renova sozinho e a pessoa nem percebe', async () => {
  await abrir();
  await entrar();
  servidor.vencerTokenDeAcesso();
  expect(await ponte('tutor.perguntar', 'Could I have the check, please?')).toMatchObject({ ok: true });
  expect(servidor.renovacoes()).toBe(1);
  expect(await ponte<EstadoConta>('conta.obter')).toMatchObject({ logada: true });
});

test('token que o servidor já não aceita e não renova: volta para "precisa entrar"', async () => {
  await abrir();
  await entrar();
  servidor.encerrarSessoes();
  expect(await ponte('tutor.perguntar', 'Could I have the check, please?')).toMatchObject({ ok: false, erro: { codigo: 'precisa-entrar' } });
  expect(await ponte<EstadoConta>('conta.obter')).toMatchObject({ logada: false, modo: 'sem-conta' });
});

test('muitos pedidos de código: espera o Retry-After do servidor, ou 60 s sem ele', async () => {
  await abrir({ muitasTentativas: { retryAfter: 42 } });
  expect(await ponte('conta.pedirCodigo', 'ana@exemplo.com')).toMatchObject({ ok: false, erro: { codigo: 'muitas-tentativas', esperarSegundos: 42 } });
  await servidor.fechar();
  await s.encerrar();
  await abrir({ muitasTentativas: { retryAfter: null } });
  expect(await ponte('conta.pedirCodigo', 'ana@exemplo.com')).toMatchObject({ ok: false, erro: { codigo: 'muitas-tentativas', esperarSegundos: 60 } });
});

test('entradas inválidas nem chegam ao servidor', async () => {
  await abrir();
  expect(await ponte('conta.pedirCodigo', 'sem-arroba')).toMatchObject({ ok: false });
  expect(await ponte('conta.entrar', 'ana@exemplo.com', '12')).toMatchObject({ ok: false });
  // Plano fora da lista: a ponte recusa antes de qualquer pedido.
  await expect(ponte('conta.assinar', 'ouro', 'mensal')).rejects.toThrow();
  expect(servidor.chamadas).toEqual([]);
});

test('uma ANTHROPIC_API_KEY no ambiente não vale nada: sem login o tutor pede para entrar, com login o pedido vai ao servidor', async () => {
  await abrir({}, { ANTHROPIC_API_KEY: 'chave-so-de-teste' });
  expect(await ponte<EstadoConta>('conta.obter')).toMatchObject({ modo: 'sem-conta', logada: false });
  expect(await ponte('tutor.perguntar', 'Hello there')).toMatchObject({ ok: false, erro: { codigo: 'precisa-entrar' } });
  expect(servidor.chamadas.some((c) => c.caminho === '/v1/tutor/explicar')).toBe(false);

  await entrar();
  expect(await ponte<EstadoConta>('conta.obter')).toMatchObject({ modo: 'conta', logada: true, email: 'ana@exemplo.com' });
  expect(await ponte('tutor.perguntar', 'Hello there')).toMatchObject({ ok: true });
  expect(servidor.chamadas.some((c) => c.caminho === '/v1/tutor/explicar')).toBe(true);
});

test('com o tutor falso de teste e sem login o modo é "teste"; com login a conta vale', async () => {
  await abrir({}, { INGLES_TUTOR: 'falso' });
  expect(await ponte<EstadoConta>('conta.obter')).toMatchObject({ modo: 'teste', logada: false });
  expect(await ponte('tutor.perguntar', 'Hello there')).toMatchObject({ ok: true });
  await entrar();
  expect(await ponte<EstadoConta>('conta.obter')).toMatchObject({ modo: 'conta', logada: true });
  // Com login o falso não esconde o servidor: o pedido passa pela conta de verdade.
  expect(await ponte('tutor.perguntar', 'Hello there')).toMatchObject({ ok: true });
  expect(servidor.chamadas.some((c) => c.caminho === '/v1/tutor/explicar')).toBe(true);
});

test('a sessão guardada sobrevive a fechar e abrir o app', async () => {
  servidor = await iniciarServidorFalso();
  const primeira = await abrirApp({ INGLES_SERVIDOR_URL: servidor.url, INGLES_TUTOR: '' });
  s = primeira;
  await entrar();
  await primeira.app.close();
  // Mesma pasta de dados, app novo.
  const { _electron: electron } = await import('@playwright/test');
  const { ambienteDeTeste, lancamento, paginaDe } = await import('./app');
  const app = await electron.launch({ ...lancamento(), env: ambienteDeTeste(primeira.dados, { INGLES_SERVIDOR_URL: servidor.url, INGLES_TUTOR: '' }) });
  try {
    const chat = await paginaDe(app, '/chat/');
    await expect
      .poll(() => chat.evaluate(() => (globalThis as unknown as { ingles: { conta: { obter(): Promise<{ logada: boolean }> } } }).ingles.conta.obter().then((e) => e.logada)))
      .toBe(true);
  } finally {
    await app.close().catch(() => undefined);
    await primeira.encerrar();
  }
});
