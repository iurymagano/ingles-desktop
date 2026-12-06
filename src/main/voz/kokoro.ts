import type { StatusVoz } from '../../shared/tipos';
import { resumoSeguroDeErro } from '../tutor/sanitizar';
import { codificarWavPcm16, concatenarAudio, dividirEmFrases, silencio } from './wav';

export const MODELO_KOKORO = 'onnx-community/Kokoro-82M-v1.0-ONNX';
const NOVA_TENTATIVA_APOS_MS = 60_000;

export interface MotorKokoro {
  estado(): 'inativo' | 'carregando' | 'pronto' | 'falhou';
  /** Começa a baixar/carregar o modelo em segundo plano. Seguro chamar várias vezes. */
  preparar(): Promise<void>;
  /** Gera um WAV (PCM16, mono, 24 kHz). Só use com estado() === 'pronto'. */
  sintetizar(texto: string, voz: string, velocidade: number): Promise<Buffer>;
}

interface OpcoesKokoro {
  /** Onde o modelo (~90 MB) fica guardado depois do primeiro download. */
  dirModelos: string;
  aoStatus(s: StatusVoz): void;
  log?(linha: string): void;
  agora?(): number;
}

// Tipos mínimos do kokoro-js (o pacote é carregado sob demanda).
interface RawAudioLike {
  audio: Float32Array;
  sampling_rate: number;
}
interface KokoroLike {
  generate(texto: string, opts: { voice: string; speed: number }): Promise<RawAudioLike>;
}

/**
 * Kokoro roda dentro do próprio processo main do Electron (verificado: onnxruntime-node funciona
 * ali). O módulo é importado só no primeiro uso, para não pesar na abertura do app.
 */
export function criarMotorKokoro(op: OpcoesKokoro): MotorKokoro {
  const log = op.log ?? ((l: string) => console.error(l));
  const agora = op.agora ?? Date.now;
  let estado: 'inativo' | 'carregando' | 'pronto' | 'falhou' = 'inativo';
  let instancia: KokoroLike | null = null;
  let carregando: Promise<void> | null = null;
  let falhouEm = 0;
  let fila: Promise<unknown> = Promise.resolve();

  async function carregar(): Promise<void> {
    op.aoStatus({ estado: 'carregando' });
    const { env } = await import('@huggingface/transformers');
    env.cacheDir = op.dirModelos;
    const { KokoroTTS } = await import('kokoro-js');
    let ultimoPct = -1;
    const tts = await KokoroTTS.from_pretrained(MODELO_KOKORO, {
      dtype: 'q8',
      device: 'cpu',
      progress_callback: (p: { status?: string; file?: string; progress?: number }) => {
        if (p.status === 'progress' && typeof p.progress === 'number' && p.file?.endsWith('.onnx')) {
          const pct = Math.round(p.progress);
          if (pct !== ultimoPct) {
            ultimoPct = pct;
            op.aoStatus({ estado: 'baixando', pct });
          }
        }
      },
    });
    instancia = tts as unknown as KokoroLike;
  }

  return {
    estado: () => estado,

    preparar() {
      if (estado === 'pronto') return Promise.resolve();
      if (carregando) return carregando;
      if (estado === 'falhou' && agora() - falhouEm < NOVA_TENTATIVA_APOS_MS) return Promise.resolve();
      estado = 'carregando';
      carregando = carregar()
        .then(() => {
          estado = 'pronto';
          op.aoStatus({ estado: 'pronta' });
        })
        .catch((erro: unknown) => {
          estado = 'falhou';
          falhouEm = agora();
          log(`[voz] Kokoro não carregou: ${resumoSeguroDeErro(erro)}`);
          op.aoStatus({ estado: 'indisponivel' });
        })
        .finally(() => {
          carregando = null;
        });
      return carregando;
    },

    sintetizar(texto, voz, velocidade) {
      // O ONNX não gosta de duas inferências ao mesmo tempo no mesmo modelo: uma de cada vez.
      const tarefa = fila.then(async () => {
        if (!instancia) throw new Error('Kokoro não está pronto');
        const partes: Float32Array[] = [];
        let taxa = 24000;
        for (const frase of dividirEmFrases(texto)) {
          const r = await instancia.generate(frase, { voice: voz, speed: velocidade });
          taxa = r.sampling_rate;
          if (partes.length) partes.push(silencio(0.12, taxa));
          partes.push(r.audio);
        }
        if (!partes.length) throw new Error('texto vazio');
        return codificarWavPcm16(concatenarAudio(partes), taxa);
      });
      fila = tarefa.catch(() => undefined);
      return tarefa;
    },
  };
}
