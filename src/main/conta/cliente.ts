// Cliente HTTP do contrato com o servidor (src/shared/api-servidor.ts). Sem Electron: o fetch entra de fora.
import type { z } from 'zod';
import {
  type Assinatura,
  type Ciclo,
  type CodigoErroServidor,
  type Conta,
  type PlanoPago,
  ROTAS,
  type Sessao,
  type Uso,
} from '../../shared/api-servidor';
import type { LimiteAtingido } from '../../shared/conta';
import { sanitizar } from '../tutor/sanitizar';
import {
  EsquemaConta,
  EsquemaErroServidor,
  EsquemaRespostaCancelar,
  EsquemaRespostaCheckout,
  EsquemaRespostaCodigo,
  EsquemaRespostaEntrar,
  EsquemaRespostaExcluir,
  EsquemaRespostaPortal,
  EsquemaRespostaRenovar,
  EsquemaRespostaTutor,
} from './esquemas';

export const TIMEOUT_PADRAO_MS = 15_000;
/** O tutor espera a IA responder (o servidor tem o próprio limite de 30 s, com uma nova tentativa). */
export const TIMEOUT_TUTOR_MS = 70_000;
const MAX_RESPOSTA_BYTES = 1_000_000;

/** O que o cliente usa do `fetch` (o do Node, o `net.fetch` do Electron ou um falso nos testes). */
export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export type CodigoFalha = CodigoErroServidor | 'desconhecido';

/** Tudo o que pode dar errado numa chamada, sem exceção: quem chama decide o que mostrar. */
export type FalhaServidor =
  | {
      tipo: 'http';
      status: number;
      codigo: CodigoFalha;
      mensagem: string | null;
      limite?: LimiteAtingido | undefined;
      /** Só no 429: quantos segundos esperar (cabeçalho Retry-After; 60 se não vier). */
      esperarSegundos?: number | undefined;
    }
  | { tipo: 'rede' }
  | { tipo: 'timeout' }
  /** O servidor respondeu 2xx, mas com um corpo fora do contrato. */
  | { tipo: 'formato' };

export type Retorno<T> = { ok: true; valor: T } | { ok: false; falha: FalhaServidor };

export interface RespostaTutorBruta {
  resposta: unknown;
  uso: Uso;
}

export interface ClienteServidorLike {
  pedirCodigo(email: string): Promise<Retorno<void>>;
  entrar(email: string, codigo: string): Promise<Retorno<{ sessao: Sessao; conta: Conta }>>;
  renovar(tokenRenovacao: string): Promise<Retorno<Sessao>>;
  sair(tokenAcesso: string): Promise<Retorno<void>>;
  conta(tokenAcesso: string): Promise<Retorno<Conta>>;
  explicar(tokenAcesso: string, texto: string): Promise<Retorno<RespostaTutorBruta>>;
  conversar(tokenAcesso: string, pedido: unknown): Promise<Retorno<RespostaTutorBruta>>;
  corrigir(tokenAcesso: string, texto: string): Promise<Retorno<RespostaTutorBruta>>;
  checkout(tokenAcesso: string, plano: PlanoPago, ciclo: Ciclo): Promise<Retorno<string>>;
  portal(tokenAcesso: string): Promise<Retorno<string>>;
  cancelar(tokenAcesso: string): Promise<Retorno<Assinatura>>;
  /** Apaga a conta no servidor (e encerra a assinatura na hora). Não tem volta. */
  excluir(tokenAcesso: string): Promise<Retorno<void>>;
}

export interface OpcoesCliente {
  /** Endereço do servidor, sem a rota (ex.: https://api.exemplo.com). */
  base: string;
  fetch: FetchLike;
  timeoutMs?: number;
  timeoutTutorMs?: number;
}

const CODIGOS_CONHECIDOS: readonly CodigoErroServidor[] = [
  'entrada_invalida',
  'codigo_invalido',
  'nao_autenticado',
  'limite_atingido',
  'sem_assinatura',
  'muitas_tentativas',
  'erro_ia',
  'indisponivel',
];

/** Sem corpo no formato do contrato (ex.: uma página de erro de proxy), o código vem do status. */
export function codigoPeloStatus(status: number): CodigoFalha {
  if (status === 400) return 'entrada_invalida';
  if (status === 401) return 'nao_autenticado';
  if (status === 402) return 'limite_atingido';
  if (status === 404) return 'sem_assinatura';
  if (status === 429) return 'muitas_tentativas';
  if (status === 502) return 'erro_ia';
  if (status >= 500) return 'indisponivel';
  return 'desconhecido';
}

function mensagemLimpa(texto: string | undefined): string | null {
  const t = texto === undefined ? '' : sanitizar(texto).trim().slice(0, 300);
  return t ? t : null;
}

export function juntarUrl(base: string, caminho: string): string {
  return `${base.replace(/\/+$/, '')}${caminho}`;
}

interface Rota {
  readonly metodo: 'GET' | 'POST' | 'DELETE';
  readonly caminho: string;
  readonly autenticada: boolean;
}

/**
 * Excluir a conta: DELETE /v1/conta -> { excluida: true }. O servidor (feat/servidor) cria a rota como
 * `ROTAS.excluirConta` no contrato; até as duas branches se juntarem o app usa esta cópia.
 * TODO: trocar por `ROTAS.excluirConta` quando o contrato tiver a rota.
 */
export const ROTA_EXCLUIR_CONTA: Rota = { metodo: 'DELETE', caminho: '/v1/conta', autenticada: true };

export class ClienteServidor implements ClienteServidorLike {
  private readonly timeoutMs: number;
  private readonly timeoutTutorMs: number;

  constructor(private readonly op: OpcoesCliente) {
    this.timeoutMs = op.timeoutMs ?? TIMEOUT_PADRAO_MS;
    this.timeoutTutorMs = op.timeoutTutorMs ?? TIMEOUT_TUTOR_MS;
  }

  private async chamar<T>(
    rota: Rota,
    esquema: z.ZodType<T> | null,
    opcoes: { token?: string | undefined; corpo?: unknown; timeoutMs?: number },
  ): Promise<Retorno<T>> {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (rota.autenticada) {
      if (!opcoes.token) return { ok: false, falha: { tipo: 'http', status: 401, codigo: 'nao_autenticado', mensagem: null } };
      headers.Authorization = `Bearer ${opcoes.token}`;
    }
    const init: RequestInit = {
      method: rota.metodo,
      headers,
      // Um redirecionamento levaria o token para outro endereço: o servidor da conta não redireciona.
      redirect: 'error',
      signal: AbortSignal.timeout(opcoes.timeoutMs ?? this.timeoutMs),
    };
    if (rota.metodo === 'POST') {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(opcoes.corpo ?? {});
    }

    let resposta: Response;
    let texto: string;
    try {
      resposta = await this.op.fetch(juntarUrl(this.op.base, rota.caminho), init);
      texto = await resposta.text();
    } catch (erro) {
      const nome = (erro as { name?: unknown } | null)?.name;
      return { ok: false, falha: { tipo: nome === 'TimeoutError' || nome === 'AbortError' ? 'timeout' : 'rede' } };
    }
    if (texto.length > MAX_RESPOSTA_BYTES) return { ok: false, falha: { tipo: 'formato' } };

    let json: unknown;
    try {
      json = texto ? JSON.parse(texto) : undefined;
    } catch {
      json = undefined;
    }

    if (!resposta.ok) return { ok: false, falha: falhaHttp(resposta.status, json, resposta.headers.get('retry-after')) };
    if (!esquema) return { ok: true, valor: undefined as T };
    const lido = esquema.safeParse(json);
    return lido.success ? { ok: true, valor: lido.data } : { ok: false, falha: { tipo: 'formato' } };
  }

  async pedirCodigo(email: string): Promise<Retorno<void>> {
    const r = await this.chamar(ROTAS.pedirCodigo, EsquemaRespostaCodigo, { corpo: { email } });
    return r.ok ? { ok: true, valor: undefined } : r;
  }

  entrar(email: string, codigo: string): Promise<Retorno<{ sessao: Sessao; conta: Conta }>> {
    return this.chamar(ROTAS.entrar, EsquemaRespostaEntrar, { corpo: { email, codigo } });
  }

  async renovar(tokenRenovacao: string): Promise<Retorno<Sessao>> {
    const r = await this.chamar(ROTAS.renovar, EsquemaRespostaRenovar, { corpo: { tokenRenovacao } });
    return r.ok ? { ok: true, valor: r.valor.sessao } : r;
  }

  sair(tokenAcesso: string): Promise<Retorno<void>> {
    return this.chamar<void>(ROTAS.sair, null, { token: tokenAcesso });
  }

  conta(tokenAcesso: string): Promise<Retorno<Conta>> {
    return this.chamar(ROTAS.conta, EsquemaConta, { token: tokenAcesso });
  }

  explicar(tokenAcesso: string, texto: string): Promise<Retorno<RespostaTutorBruta>> {
    return this.chamar(ROTAS.explicar, EsquemaRespostaTutor, { token: tokenAcesso, corpo: { texto }, timeoutMs: this.timeoutTutorMs });
  }

  conversar(tokenAcesso: string, pedido: unknown): Promise<Retorno<RespostaTutorBruta>> {
    return this.chamar(ROTAS.conversar, EsquemaRespostaTutor, { token: tokenAcesso, corpo: { pedido }, timeoutMs: this.timeoutTutorMs });
  }

  corrigir(tokenAcesso: string, texto: string): Promise<Retorno<RespostaTutorBruta>> {
    return this.chamar(ROTAS.corrigir, EsquemaRespostaTutor, { token: tokenAcesso, corpo: { texto }, timeoutMs: this.timeoutTutorMs });
  }

  async checkout(tokenAcesso: string, plano: PlanoPago, ciclo: Ciclo): Promise<Retorno<string>> {
    const r = await this.chamar(ROTAS.checkout, EsquemaRespostaCheckout, { token: tokenAcesso, corpo: { plano, ciclo } });
    return r.ok ? { ok: true, valor: r.valor.url } : r;
  }

  async portal(tokenAcesso: string): Promise<Retorno<string>> {
    const r = await this.chamar(ROTAS.portal, EsquemaRespostaPortal, { token: tokenAcesso });
    return r.ok ? { ok: true, valor: r.valor.url } : r;
  }

  async cancelar(tokenAcesso: string): Promise<Retorno<Assinatura>> {
    const r = await this.chamar(ROTAS.cancelar, EsquemaRespostaCancelar, { token: tokenAcesso });
    return r.ok ? { ok: true, valor: r.valor.assinatura } : r;
  }

  async excluir(tokenAcesso: string): Promise<Retorno<void>> {
    const r = await this.chamar(ROTA_EXCLUIR_CONTA, EsquemaRespostaExcluir, { token: tokenAcesso });
    return r.ok ? { ok: true, valor: undefined } : r;
  }
}

export const ESPERA_PADRAO_S = 60;
const ESPERA_MAXIMA_S = 3600;

/** Retry-After em segundos ("30") ou em data HTTP; fora disso, ou com valor absurdo, null. */
export function lerRetryAfter(valor: string | null, agora: number = Date.now()): number | null {
  if (!valor) return null;
  const texto = valor.trim();
  const segundos = /^\d+$/.test(texto) ? Number(texto) : Math.ceil((Date.parse(texto) - agora) / 1000);
  if (!Number.isFinite(segundos) || segundos < 0) return null;
  return Math.min(Math.max(segundos, 1), ESPERA_MAXIMA_S);
}

function falhaHttp(status: number, json: unknown, retryAfter: string | null): FalhaServidor {
  const espera = status === 429 ? { esperarSegundos: lerRetryAfter(retryAfter) ?? ESPERA_PADRAO_S } : {};
  const lido = EsquemaErroServidor.safeParse(json);
  if (!lido.success) return { tipo: 'http', status, codigo: codigoPeloStatus(status), mensagem: null, ...espera };
  const { codigo, mensagem, limite } = lido.data.erro;
  const conhecido = CODIGOS_CONHECIDOS.find((c) => c === codigo);
  return {
    tipo: 'http',
    status,
    codigo: conhecido ?? codigoPeloStatus(status),
    mensagem: mensagemLimpa(mensagem),
    ...(limite ? { limite } : {}),
    ...espera,
  };
}
