// Repetir em loop (shadowing): toca a frase N vezes, com uma pausa depois de cada uma para o
// aluno repetir em voz alta. Só lógica pura, sem tela nem som, para valer nos testes.

export const REPETICOES_OPCOES = [3, 5, 10] as const;
export const REPETICOES_PADRAO = 3;
/** Silêncio depois de cada audição, para repetir em voz alta. */
export const PAUSA_LOOP_MS = 1500;

const REPETICOES_MAX = 20;
const PAUSA_MAX_MS = 10_000;

export type PassoLoop =
  | { tipo: 'tocar'; vez: number; de: number }
  | { tipo: 'pausa'; vez: number; de: number; ms: number };

/** "tocar 1, pausa 1, tocar 2, pausa 2, ...": a última audição também ganha a pausa, para repetir. */
export function agendaDoLoop(vezes: number, pausaMs: number = PAUSA_LOOP_MS): PassoLoop[] {
  const de = Math.min(REPETICOES_MAX, Math.max(1, Math.floor(Number.isFinite(vezes) ? vezes : REPETICOES_PADRAO)));
  const ms = Math.min(PAUSA_MAX_MS, Math.max(0, Math.round(Number.isFinite(pausaMs) ? pausaMs : PAUSA_LOOP_MS)));
  const passos: PassoLoop[] = [];
  for (let vez = 1; vez <= de; vez++) {
    passos.push({ tipo: 'tocar', vez, de });
    passos.push({ tipo: 'pausa', vez, de, ms });
  }
  return passos;
}

export type FimLoop = 'concluido' | 'parado' | 'erro';

export interface DepsLoop {
  /** Toca uma vez. 'cancelado' = outro áudio ou o botão Parar interrompeu. */
  tocar(passo: Extract<PassoLoop, { tipo: 'tocar' }>): Promise<'ok' | 'cancelado' | 'erro'>;
  /** Espera `ms`; quem chama pode resolver antes se o loop for parado. */
  esperar(ms: number): Promise<void>;
  /** Avisado antes de cada passo (para a tela mostrar "2/3" e "pausa"). */
  aoPasso?(passo: PassoLoop): void;
  /** `true` quando o loop precisa parar. Conferido entre os passos. */
  parado(): boolean;
}

/** Percorre a agenda. Para na hora quando `parado()` vira verdadeiro ou quando a audição falha. */
export async function executarLoop(agenda: readonly PassoLoop[], deps: DepsLoop): Promise<FimLoop> {
  for (const passo of agenda) {
    if (deps.parado()) return 'parado';
    deps.aoPasso?.(passo);
    if (passo.tipo === 'tocar') {
      const r = await deps.tocar(passo);
      if (r === 'erro') return 'erro';
      if (r === 'cancelado' || deps.parado()) return 'parado';
    } else if (passo.ms > 0) {
      await deps.esperar(passo.ms);
      if (deps.parado()) return 'parado';
    }
  }
  return 'concluido';
}
