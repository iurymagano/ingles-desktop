import type { ResultadoConversa, ResultadoCorrecao, ResultadoTutor } from '../../shared/tipos';
import {
  type ContaParaTutor,
  conversarPeloServidor,
  corrigirPeloServidor,
  perguntarPeloServidor,
} from '../conta/tutor-servidor';
import { ERRO_PRECISA_ENTRAR } from './erros';
import { conversarFalso, corrigirFalso, perguntarFalso } from './falso';

/**
 * O tutor falso (INGLES_TUTOR=falso) só vale em teste ou em desenvolvimento: com INGLES_TESTE=1 (os e2e e a fumaça) ou
 * fora do app empacotado (`npm run dev`). No app instalado sem modo de teste, a variável é ignorada: sem isso, quem
 * controla o ambiente pularia o login e receberia respostas falsas.
 */
export function tutorFalsoAtivo(env: NodeJS.ProcessEnv, empacotado: boolean): boolean {
  if (env.INGLES_TUTOR !== 'falso') return false;
  return env.INGLES_TESTE === '1' || !empacotado;
}

/** A conta, como o tutor a enxerga: saber se há login e chamar o servidor. */
export type ContaDoTutor = ContaParaTutor & { logada(): boolean };

export type RotaTutor = 'servidor' | 'falso' | 'entrar';

/**
 * Quem responde ao tutor. O app nunca fala com a Anthropic: todo pedido vai ao servidor, com o login da conta.
 * 1. com login -> servidor;
 * 2. sem login, com o tutor falso (só em teste ou dev) -> falso;
 * 3. sem nada -> pede para entrar.
 * O tutor falso não vale no lugar do servidor: assim o teste de ponta a ponta com um servidor falso passa pela conta de verdade.
 */
export function escolherRota(op: { logada: boolean; falso: boolean }): RotaTutor {
  if (op.logada) return 'servidor';
  return op.falso ? 'falso' : 'entrar';
}

function rotaDe(conta: ContaDoTutor | undefined, env: NodeJS.ProcessEnv, empacotado: boolean): RotaTutor {
  return escolherRota({ logada: conta?.logada() ?? false, falso: tutorFalsoAtivo(env, empacotado) });
}

/** Pontos de entrada do tutor: cada um escolhe entre o servidor da conta e o falso. */
export async function perguntar(
  texto: string,
  env: NodeJS.ProcessEnv,
  conta: ContaDoTutor | undefined,
  empacotado: boolean,
): Promise<ResultadoTutor> {
  switch (rotaDe(conta, env, empacotado)) {
    case 'falso':
      return perguntarFalso(texto);
    case 'servidor':
      return perguntarPeloServidor(texto, conta as ContaDoTutor);
    case 'entrar':
      return { ok: false, erro: ERRO_PRECISA_ENTRAR };
  }
}

export async function conversar(
  pedido: unknown,
  env: NodeJS.ProcessEnv,
  conta: ContaDoTutor | undefined,
  empacotado: boolean,
): Promise<ResultadoConversa> {
  switch (rotaDe(conta, env, empacotado)) {
    case 'falso':
      return conversarFalso(pedido);
    case 'servidor':
      return conversarPeloServidor(pedido, conta as ContaDoTutor);
    case 'entrar':
      return { ok: false, erro: ERRO_PRECISA_ENTRAR };
  }
}

export async function corrigir(
  texto: string,
  env: NodeJS.ProcessEnv,
  conta: ContaDoTutor | undefined,
  empacotado: boolean,
): Promise<ResultadoCorrecao> {
  switch (rotaDe(conta, env, empacotado)) {
    case 'falso':
      return corrigirFalso(texto);
    case 'servidor':
      return corrigirPeloServidor(texto, conta as ContaDoTutor);
    case 'entrar':
      return { ok: false, erro: ERRO_PRECISA_ENTRAR };
  }
}
