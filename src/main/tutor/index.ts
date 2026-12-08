import type { ResultadoConversa, ResultadoCorrecao, ResultadoTutor } from '../../shared/tipos';
import type { ConfigMain } from '../config';
import { type DepsClaude, MODELO_PADRAO, conversarComClaude, corrigirComClaude, perguntarAoClaude } from './cliente';
import { conversarFalso, corrigirFalso, perguntarFalso } from './falso';

export { MODELO_PADRAO };

export function tutorFalsoAtivo(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.INGLES_TUTOR === 'falso';
}

function depsDoClaude(config: ConfigMain): DepsClaude {
  return { obterChave: () => config.obterChaveClaude(), obterModelo: () => config.modeloEfetivo() };
}

/** Pontos de entrada do tutor: cada um escolhe entre o Claude de verdade e o falso. */
export async function perguntar(texto: string, config: ConfigMain, env: NodeJS.ProcessEnv = process.env): Promise<ResultadoTutor> {
  if (tutorFalsoAtivo(env)) return perguntarFalso(texto);
  return perguntarAoClaude(texto, depsDoClaude(config));
}

export async function conversar(pedido: unknown, config: ConfigMain, env: NodeJS.ProcessEnv = process.env): Promise<ResultadoConversa> {
  if (tutorFalsoAtivo(env)) return conversarFalso(pedido);
  return conversarComClaude(pedido, depsDoClaude(config));
}

export async function corrigir(texto: string, config: ConfigMain, env: NodeJS.ProcessEnv = process.env): Promise<ResultadoCorrecao> {
  if (tutorFalsoAtivo(env)) return corrigirFalso(texto);
  return corrigirComClaude(texto, depsDoClaude(config));
}
