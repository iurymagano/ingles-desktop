import { getConnInfo } from '@hono/node-server/conninfo';
import { createHmac } from 'node:crypto';
import type { Context, MiddlewareHandler } from 'hono';
import type { RegistroConta } from '../banco/interface';
import type { Dependencias } from '../deps';
import { ErroApi, MENSAGENS } from '../erros';
import type { UsuarioAuth } from '../auth/interface';

export type Ambiente = {
  Variables: { usuario: UsuarioAuth; conta: RegistroConta; token: string };
};
export type Contexto = Context<Ambiente>;

/** Corpo JSON do pedido; vazio ou quebrado vira 400 (nunca 500). */
export async function lerJson(c: Context): Promise<Record<string, unknown>> {
  let corpo: unknown;
  try {
    corpo = await c.req.json();
  } catch {
    throw new ErroApi('entrada_invalida', MENSAGENS.pedidoInvalido);
  }
  if (!corpo || typeof corpo !== 'object' || Array.isArray(corpo)) {
    throw new ErroApi('entrada_invalida', MENSAGENS.pedidoInvalido);
  }
  return corpo as Record<string, unknown>;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function normalizarEmail(valor: unknown): string | null {
  if (typeof valor !== 'string') return null;
  const email = valor.trim().toLowerCase();
  return email.length <= 254 && EMAIL.test(email) ? email : null;
}

/**
 * IP de quem chamou. Só atrás da Vercel (config.confiarEmCabecalhosDeIp) vale o que ela põe em `x-vercel-forwarded-for`
 * ou `x-real-ip`; em qualquer outro lugar o cliente forjaria o cabeçalho e escaparia do limite por IP, então vale o
 * endereço da conexão. Sem nenhum, null (só o e-mail entra no limite).
 */
export function obterIp(c: Context, deps: Dependencias): string | null {
  if (deps.config.confiarEmCabecalhosDeIp) {
    const direto = c.req.header('x-vercel-forwarded-for') ?? c.req.header('x-real-ip');
    const primeiro = direto?.split(',')[0]?.trim();
    if (primeiro) return primeiro;
  }
  try {
    return getConnInfo(c).remote.address ?? null;
  } catch {
    return null;
  }
}

/** Hash de e-mail e IP para o limite de pedidos de código: o banco guarda por no máximo 1 hora e nunca vê o valor puro. */
export function hashChave(deps: Dependencias, tipo: 'email' | 'ip' | 'entrar-par' | 'entrar-email' | 'entrar-ip' | 'renovar-ip', valor: string): string {
  return createHmac('sha256', deps.segredoHash).update(`${tipo}:${valor}`).digest('hex');
}

/** Exige `Authorization: Bearer <token>`, confere o token e carrega a conta (criando-a se o banco foi zerado). */
export function exigirLogin(deps: Dependencias): MiddlewareHandler<Ambiente> {
  return async (c, next) => {
    const cabecalho = c.req.header('authorization') ?? '';
    const token = /^Bearer\s+(\S+)$/i.exec(cabecalho)?.[1];
    if (!token) throw new ErroApi('nao_autenticado', MENSAGENS.naoAutenticado);
    const usuario = await deps.auth.validar(token);
    if (!usuario) throw new ErroApi('nao_autenticado', MENSAGENS.naoAutenticado);
    const conta = (await deps.banco.buscarConta(usuario.id)) ?? (await deps.banco.garantirConta(usuario.id, usuario.email));
    c.set('usuario', usuario);
    c.set('conta', conta);
    c.set('token', token);
    await next();
  };
}
