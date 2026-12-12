// Peças comuns dos testes da conta: respostas do servidor, conta de exemplo e um cliente falso.
import type { Assinatura, Conta, Sessao, Uso } from '../../src/shared/api-servidor';
import type { ClienteServidorLike, FalhaServidor, RespostaTutorBruta, Retorno } from '../../src/main/conta/cliente';

export function uso(extra: Partial<Uso> = {}): Uso {
  return { hoje: 1, limiteDia: 10, mes: 1, limiteMes: null, renovaEm: '2026-12-13T03:00:00.000Z', ...extra };
}

export function conta(extra: Partial<Conta> = {}): Conta {
  return { email: 'ana@exemplo.com', plano: 'gratis', uso: uso(), assinatura: null, tutorAvancado: false, ...extra };
}

export function assinatura(extra: Partial<Assinatura> = {}): Assinatura {
  return { plano: 'pro', ciclo: 'mensal', status: 'ativa', ateEm: '2027-01-12T12:00:00.000Z', ...extra };
}

/** Tokens montados em partes (e sem aparência de chave real). */
export function sessao(n: number, expiraEm: string): Sessao {
  return { tokenAcesso: `acesso-teste-${n}-aaaaaaaa`, tokenRenovacao: `renovacao-teste-${n}-bbbbbbbb`, expiraEm };
}

export function json(status: number, corpo: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(corpo), { status, headers: { 'content-type': 'application/json', ...headers } });
}

export function erroServidor(codigo: string, mensagem = 'Mensagem do servidor.', extra: Record<string, unknown> = {}): unknown {
  return { erro: { codigo, mensagem, ...extra } };
}

export const ok = <T>(valor: T): Retorno<T> => ({ ok: true, valor });
export const falha = <T = never>(f: FalhaServidor): Retorno<T> => ({ ok: false, falha: f });
export const http = (status: number, codigo: string, extra: Partial<Extract<FalhaServidor, { tipo: 'http' }>> = {}): FalhaServidor =>
  ({ tipo: 'http', status, codigo, mensagem: null, ...extra }) as FalhaServidor;

/** Resposta do tutor do servidor com uma explicação válida. */
export const RESPOSTA_EXPLICAR = {
  entrada_idioma: 'pt',
  frase_en: 'Could I have the check, please?',
  traducao_pt: 'Posso pedir a conta, por favor?',
  trechos: [{ en: 'the check', pt: 'a conta' }],
  exemplos: [],
};

type Fn<K extends keyof ClienteServidorLike> = ClienteServidorLike[K];

/** Cliente falso: cada método é um vi.fn-like trocável, com chamadas registradas. */
export function clienteFalso(parcial: Partial<ClienteServidorLike> = {}): ClienteServidorLike & { chamadas: string[] } {
  const chamadas: string[] = [];
  const padrao = <K extends keyof ClienteServidorLike>(nome: K, valor: Retorno<unknown>): Fn<K> =>
    ((...args: unknown[]) => {
      chamadas.push(`${nome}:${args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(',')}`);
      return Promise.resolve(valor);
    }) as Fn<K>;
  const base: ClienteServidorLike = {
    pedirCodigo: padrao('pedirCodigo', ok(undefined)),
    entrar: padrao('entrar', falha({ tipo: 'rede' })),
    renovar: padrao('renovar', falha({ tipo: 'rede' })),
    sair: padrao('sair', ok(undefined)),
    conta: padrao('conta', ok(conta())),
    explicar: padrao('explicar', ok<RespostaTutorBruta>({ resposta: RESPOSTA_EXPLICAR, uso: uso({ hoje: 2 }) })),
    conversar: padrao('conversar', falha({ tipo: 'rede' })),
    corrigir: padrao('corrigir', falha({ tipo: 'rede' })),
    checkout: padrao('checkout', ok('https://checkout.stripe.com/c/pay/cs_teste')),
    portal: padrao('portal', ok('https://billing.stripe.com/p/session/teste')),
    cancelar: padrao('cancelar', ok(assinatura())),
    excluir: padrao('excluir', ok(undefined)),
  };
  return Object.assign({ ...base, ...parcial }, { chamadas });
}
