import type { ResultadoConversa, ResultadoCorrecao, ResultadoTutor } from '../../shared/tipos';
import type { ConfigMain } from '../config';
import {
  type ContaParaTutor,
  conversarPeloServidor,
  corrigirPeloServidor,
  perguntarPeloServidor,
} from '../conta/tutor-servidor';
import { type DepsClaude, MODELO_PADRAO, conversarComClaude, corrigirComClaude, perguntarAoClaude } from './cliente';
import { ERRO_PRECISA_ENTRAR } from './erros';
import { conversarFalso, corrigirFalso, perguntarFalso } from './falso';

export { MODELO_PADRAO };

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

export type RotaTutor = 'claude' | 'servidor' | 'falso' | 'entrar';

/**
 * Quem responde ao tutor:
 * 1. chave própria (variável de ambiente ou cofre) -> Claude direto;
 * 2. sem chave, com login -> servidor;
 * 3. sem nada -> pede para entrar.
 * O tutor falso (testes) vale no lugar do Claude e de "entrar", mas não do servidor: assim o teste de ponta a ponta
 * com um servidor falso passa pela conta de verdade.
 */
export function escolherRota(op: { temChave: boolean; logada: boolean; falso: boolean }): RotaTutor {
  if (op.temChave) return op.falso ? 'falso' : 'claude';
  if (op.logada) return 'servidor';
  return op.falso ? 'falso' : 'entrar';
}

function rotaDe(config: ConfigMain, conta: ContaDoTutor | undefined, env: NodeJS.ProcessEnv, empacotado: boolean): RotaTutor {
  return escolherRota({
    temChave: config.obterChaveClaude() !== null,
    logada: conta?.logada() ?? false,
    falso: tutorFalsoAtivo(env, empacotado),
  });
}

function depsDoClaude(config: ConfigMain): DepsClaude {
  return { obterChave: () => config.obterChaveClaude(), obterModelo: () => config.modeloEfetivo() };
}

/** Pontos de entrada do tutor: cada um escolhe entre o Claude, o servidor da conta e o falso. */
export async function perguntar(
  texto: string,
  config: ConfigMain,
  env: NodeJS.ProcessEnv,
  conta: ContaDoTutor | undefined,
  empacotado: boolean,
): Promise<ResultadoTutor> {
  switch (rotaDe(config, conta, env, empacotado)) {
    case 'falso':
      return perguntarFalso(texto);
    case 'servidor':
      return perguntarPeloServidor(texto, conta as ContaDoTutor);
    case 'entrar':
      return { ok: false, erro: ERRO_PRECISA_ENTRAR };
    case 'claude':
      return perguntarAoClaude(texto, depsDoClaude(config));
  }
}

export async function conversar(
  pedido: unknown,
  config: ConfigMain,
  env: NodeJS.ProcessEnv,
  conta: ContaDoTutor | undefined,
  empacotado: boolean,
): Promise<ResultadoConversa> {
  switch (rotaDe(config, conta, env, empacotado)) {
    case 'falso':
      return conversarFalso(pedido);
    case 'servidor':
      return conversarPeloServidor(pedido, conta as ContaDoTutor);
    case 'entrar':
      return { ok: false, erro: ERRO_PRECISA_ENTRAR };
    case 'claude':
      return conversarComClaude(pedido, depsDoClaude(config));
  }
}

export async function corrigir(
  texto: string,
  config: ConfigMain,
  env: NodeJS.ProcessEnv,
  conta: ContaDoTutor | undefined,
  empacotado: boolean,
): Promise<ResultadoCorrecao> {
  switch (rotaDe(config, conta, env, empacotado)) {
    case 'falso':
      return corrigirFalso(texto);
    case 'servidor':
      return corrigirPeloServidor(texto, conta as ContaDoTutor);
    case 'entrar':
      return { ok: false, erro: ERRO_PRECISA_ENTRAR };
    case 'claude':
      return corrigirComClaude(texto, depsDoClaude(config));
  }
}
