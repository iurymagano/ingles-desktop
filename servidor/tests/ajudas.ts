import type { Hono } from 'hono';
import type { Conta, RespostaEntrar, Sessao } from '../src/app-compartilhado';
import { criarApp } from '../src/app';
import { criarDependenciasLocais, type OpcoesLocais } from '../src/fabrica';
import type { Log } from '../src/log';

export const URL_TESTE = 'http://servidor.teste';

/** Relógio dos testes: começa em um instante fixo e só anda quando o teste manda. */
export class Relogio {
  constructor(private instante: Date = new Date('2026-12-12T15:00:00.000Z')) {}
  agora = (): Date => new Date(this.instante.getTime());
  definir(iso: string): void {
    this.instante = new Date(iso);
  }
  avancar(ms: number): void {
    this.instante = new Date(this.instante.getTime() + ms);
  }
}

export const MINUTO = 60_000;
export const HORA = 60 * MINUTO;
export const DIA = 24 * HORA;

export function montar(opcoes: Partial<OpcoesLocais> & { relogio?: Relogio } = {}) {
  const relogio = opcoes.relogio ?? new Relogio();
  const linhasDeLog: string[] = [];
  const log: Log =
    opcoes.log ??
    ((nivel, evento, campos = {}) => {
      linhasDeLog.push(JSON.stringify({ nivel, evento, ...campos }));
    });
  const local = criarDependenciasLocais({ urlPublica: URL_TESTE, log, agora: relogio.agora, ...opcoes });
  const app = criarApp(local.deps);
  return { ...local, app, relogio, linhasDeLog };
}

export type AppTeste = ReturnType<typeof montar>;

/** O que os testes precisam do app: só fazer pedidos. */
type AppHttp = Pick<Hono, 'request'>;

export function chamar(app: AppHttp, metodo: string, caminho: string, opcoes: { corpo?: unknown; token?: string; ip?: string; cabecalhos?: Record<string, string>; corpoCru?: string } = {}) {
  const cabecalhos: Record<string, string> = { ...opcoes.cabecalhos };
  if (opcoes.token) cabecalhos.authorization = `Bearer ${opcoes.token}`;
  let body: string | undefined;
  if (opcoes.corpoCru !== undefined) body = opcoes.corpoCru;
  else if (opcoes.corpo !== undefined) {
    body = JSON.stringify(opcoes.corpo);
    cabecalhos['content-type'] = 'application/json';
  }
  // `ip` é o endereço da CONEXÃO (o que o Node vê no socket); IP em cabeçalho vai em `cabecalhos`.
  const conexao = opcoes.ip ? { incoming: { socket: { remoteAddress: opcoes.ip } } } : undefined;
  return app.request(caminho, { method: metodo, headers: cabecalhos, ...(body !== undefined ? { body } : {}) }, conexao);
}

export async function json<T = unknown>(r: Response): Promise<T> {
  return (await r.json()) as T;
}

/** Entra com o código local e devolve a sessão e a conta. */
export async function entrar(app: AppHttp, email = 'pessoa@exemplo.com'): Promise<{ sessao: Sessao; conta: Conta }> {
  const r = await chamar(app, 'POST', '/v1/auth/entrar', { corpo: { email, codigo: '000000' } });
  if (r.status !== 200) throw new Error(`entrar falhou: ${r.status}`);
  return json<RespostaEntrar>(r);
}

export async function conta(app: AppHttp, token: string): Promise<Conta> {
  return json<Conta>(await chamar(app, 'GET', '/v1/conta', { token }));
}

/** Faz o caminho completo de assinar no modo local: checkout, "pagar" e webhook. Devolve a conta já atualizada. */
export async function assinar(
  t: AppTeste,
  token: string,
  plano: 'pro' | 'fluente' = 'pro',
  ciclo: 'mensal' | 'anual' = 'mensal',
): Promise<Conta> {
  const r = await chamar(t.app, 'POST', '/v1/assinatura/checkout', { token, corpo: { plano, ciclo } });
  if (r.status !== 200) throw new Error(`checkout falhou: ${r.status}`);
  const { url } = await json<{ url: string }>(r);
  const pagamento = await t.app.request(new URL(url).pathname);
  if (pagamento.status !== 302) throw new Error(`pagamento falso falhou: ${pagamento.status}`);
  return conta(t.app, token);
}

/** Como `assinar`, mas também devolve o id da assinatura na (falsa) Stripe, para simular falhas e cancelamentos. */
export async function assinarComId(t: AppTeste, token: string, plano: 'pro' | 'fluente' = 'pro', ciclo: 'mensal' | 'anual' = 'mensal') {
  const r = await chamar(t.app, 'POST', '/v1/assinatura/checkout', { token, corpo: { plano, ciclo } });
  if (r.status !== 200) throw new Error(`checkout falhou: ${r.status}`);
  const { url } = await json<{ url: string }>(r);
  const idCheckout = new URL(url).pathname.split('/').pop() ?? '';
  const pagamento = await t.app.request(new URL(url).pathname);
  if (pagamento.status !== 302) throw new Error(`pagamento falso falhou: ${pagamento.status}`);
  return { conta: await conta(t.app, token), subId: t.stripe.assinaturaDoCheckout(idCheckout), idCheckout };
}

export const CAMINHO_WEBHOOK = '/v1/webhooks/pagamento';

/** Entrega um aviso assinado (do StripeFalso) ao webhook, como a Stripe faria. */
export function entregar(t: AppTeste, aviso: { corpo: string; cabecalho: string }) {
  return chamar(t.app, 'POST', CAMINHO_WEBHOOK, { corpoCru: aviso.corpo, cabecalhos: { 'stripe-signature': aviso.cabecalho, 'content-type': 'application/json' } });
}
