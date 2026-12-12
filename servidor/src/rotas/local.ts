import type { Hono } from 'hono';
import { ROTAS } from '../app-compartilhado';
import type { Dependencias } from '../deps';
import type { Ambiente } from './contexto';

const TEXTOS: Record<string, { titulo: string; texto: string }> = {
  sucesso: { titulo: 'Pagamento recebido', texto: 'Obrigado! Pode voltar ao app do Inglês Desktop: o seu plano será atualizado em instantes.' },
  cancelado: { titulo: 'Pagamento cancelado', texto: 'Nada foi cobrado. Pode voltar ao app do Inglês Desktop e tentar de novo quando quiser.' },
  portal: { titulo: 'Tudo certo', texto: 'Pode voltar ao app do Inglês Desktop.' },
};

function pagina(titulo: string, texto: string): string {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${titulo}</title><style>body{font:16px system-ui,sans-serif;max-width:32rem;margin:20vh auto;padding:0 1.5rem;color:#1b1b1f}h1{font-size:1.4rem}</style></head><body><h1>${titulo}</h1><p>${texto}</p></body></html>`;
}

const CABECALHOS_PAGINA = {
  'Content-Type': 'text/html; charset=utf-8',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
} as const;

/** Páginas para onde a Stripe devolve a pessoa depois de pagar, cancelar ou sair do portal. Sem dados da conta. */
export function rotasRetorno(app: Hono<Ambiente>): void {
  app.get('/retorno/:tipo', (c) => {
    const conteudo = TEXTOS[c.req.param('tipo')];
    if (!conteudo) return c.notFound();
    return c.html(pagina(conteudo.titulo, conteudo.texto), 200, CABECALHOS_PAGINA);
  });
}

/**
 * Só no modo local: a "página de pagamento" falsa. Abrir a URL aprova o pagamento e entrega ao
 * webhook (pela rota de verdade, com assinatura de verdade) o aviso de que a assinatura nasceu.
 */
export function rotasPagamentoLocal(app: Hono<Ambiente>, deps: Dependencias): void {
  const local = deps.pagamentoLocal;
  if (!local) return;
  app.get('/local/pagar/:id', async (c) => {
    const aviso = local.aprovarCheckout(c.req.param('id'));
    if (!aviso) return c.notFound();
    const resposta = await app.request(ROTAS.webhookPagamento.caminho, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'stripe-signature': aviso.cabecalho },
      body: aviso.corpo,
    });
    if (!resposta.ok) {
      return c.html(pagina('Não deu certo', 'O pagamento de teste não foi registrado. Veja o log do servidor.'), 500, CABECALHOS_PAGINA);
    }
    return c.redirect(aviso.urlSucesso || '/retorno/sucesso', 302);
  });
}
