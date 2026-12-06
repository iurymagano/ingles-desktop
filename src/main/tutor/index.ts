import type { ResultadoTutor } from '../../shared/tipos';
import type { ConfigMain } from '../config';
import { MODELO_PADRAO, perguntarAoClaude } from './cliente';
import { perguntarFalso } from './falso';

export { MODELO_PADRAO };

export function tutorFalsoAtivo(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.INGLES_TUTOR === 'falso';
}

/** Ponto único de entrada do tutor: escolhe entre o Claude de verdade e o falso. */
export async function perguntar(texto: string, config: ConfigMain, env: NodeJS.ProcessEnv = process.env): Promise<ResultadoTutor> {
  if (tutorFalsoAtivo(env)) return perguntarFalso(texto);
  return perguntarAoClaude(texto, {
    obterChave: () => config.obterChaveClaude(),
    obterModelo: () => config.modeloEfetivo(),
  });
}
