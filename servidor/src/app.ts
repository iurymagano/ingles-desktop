import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { routePath } from 'hono/route';
import type { Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { ROTAS, VERSAO_API } from './app-compartilhado';
import type { Dependencias } from './deps';
import { ErroApi, MENSAGENS } from './erros';
import { resumoDeErro } from './log';
import { rotasAssinatura } from './rotas/assinatura';
import { rotasAuth } from './rotas/auth';
import { type Ambiente } from './rotas/contexto';
import { rotasConta } from './rotas/conta';
import { rotasPagamentoLocal, rotasRetorno } from './rotas/local';

const LIMITE_CORPO = 64 * 1024;
/** O webhook da Stripe manda corpos maiores que os outros pedidos; ainda assim há teto, antes de ler e conferir a assinatura. */
export const LIMITE_CORPO_WEBHOOK = 256 * 1024;

/** O modelo da rota (ex.: /local/pagar/:id), para log sem valores soltos na URL. */
function rotaDe(c: Context): string {
  try {
    return routePath(c, -1);
  } catch {
    return 'desconhecida';
  }
}

/**
 * O servidor HTTP. Sem CORS de propósito: quem chama é o processo principal do Electron, não um
 * navegador, então nenhuma origem web tem permissão de falar com ele.
 */
export function criarApp(deps: Dependencias): Hono<Ambiente> {
  const app = new Hono<Ambiente>();

  app.use('*', async (c, next) => {
    const inicio = Date.now();
    await next();
    c.header('Cache-Control', 'no-store');
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Referrer-Policy', 'no-referrer');
    // Só método, rota, status e duração: nunca corpo, cabeçalho de autorização nem texto da pessoa.
    deps.log('info', 'requisicao', { metodo: c.req.method, rota: rotaDe(c), status: c.res.status, ms: Date.now() - inicio });
  });

  // Corpo grande demais nem chega a ser lido. O webhook tem teto próprio (maior): a Stripe manda corpos maiores que os
  // pedidos do app, e o corpo cru só é conferido pela assinatura depois de lido. Acima do teto: 413.
  const limiteDoCorpo = bodyLimit({
    maxSize: LIMITE_CORPO,
    onError: (c) => c.json(new ErroApi('entrada_invalida', MENSAGENS.pedidoInvalido).corpo(), 400),
  });
  const limiteDoWebhook = bodyLimit({
    maxSize: LIMITE_CORPO_WEBHOOK,
    onError: (c) => c.json(new ErroApi('entrada_invalida', MENSAGENS.corpoGrande).corpo(), 413),
  });
  app.use('/v1/*', (c, next) => (c.req.path === ROTAS.webhookPagamento.caminho ? limiteDoWebhook(c, next) : limiteDoCorpo(c, next)));

  app.get(`/${VERSAO_API}/saude`, (c) => c.json({ ok: true, versao: VERSAO_API }));

  rotasAuth(app, deps);
  rotasConta(app, deps);
  rotasAssinatura(app, deps);
  rotasRetorno(app);
  rotasPagamentoLocal(app, deps);

  app.notFound((c) => c.json({ erro: { codigo: 'entrada_invalida', mensagem: MENSAGENS.rotaInexistente } }, 404));

  app.onError((erro, c) => {
    if (erro instanceof ErroApi) {
      if (erro.esperarSegundos !== undefined) c.header('Retry-After', String(erro.esperarSegundos));
      return c.json(erro.corpo(), erro.status as ContentfulStatusCode);
    }
    deps.log('erro', 'erro_interno', { rota: rotaDe(c), detalhe: resumoDeErro(erro) });
    return c.json(new ErroApi('indisponivel', MENSAGENS.indisponivel).corpo(), 503);
  });

  return app;
}
