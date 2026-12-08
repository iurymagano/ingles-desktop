import type { StatusFala } from '../../shared/tipos';
import { resumoSeguroDeErro } from '../tutor/sanitizar';

/** Modelo inglês pequeno (base.en), quantizado: cerca de 80 MB, baixado uma vez para a pasta de modelos. */
export const MODELO_WHISPER = 'onnx-community/whisper-base.en';
const NOVA_TENTATIVA_APOS_MS = 60_000;

export interface MotorWhisper {
  estado(): 'inativo' | 'carregando' | 'pronto' | 'falhou';
  /** Começa a baixar/carregar o modelo em segundo plano. Seguro chamar várias vezes. */
  preparar(): Promise<void>;
  /** Reconhece inglês falado. Entrada: amostras float mono a 16 kHz. Só use com estado() === 'pronto'. */
  reconhecer(amostras: Float32Array): Promise<string>;
}

interface OpcoesWhisper {
  dirModelos: string;
  aoStatus(s: StatusFala): void;
  log?(linha: string): void;
  agora?(): number;
}

// Tipos mínimos do transformers.js (o pacote é carregado sob demanda).
interface ReconhecedorLike {
  (audio: Float32Array, opts?: Record<string, unknown>): Promise<{ text: string } | Array<{ text: string }>>;
}

/**
 * Whisper local pelo transformers.js, dentro do processo main (o mesmo jeito do Kokoro). Nada do que a
 * pessoa fala sai do computador: só o modelo é baixado, e uma vez só.
 */
export function criarMotorWhisper(op: OpcoesWhisper): MotorWhisper {
  const log = op.log ?? ((l: string) => console.error(l));
  const agora = op.agora ?? Date.now;
  let estado: 'inativo' | 'carregando' | 'pronto' | 'falhou' = 'inativo';
  let reconhecedor: ReconhecedorLike | null = null;
  let carregando: Promise<void> | null = null;
  let falhouEm = 0;
  let fila: Promise<unknown> = Promise.resolve();

  async function carregar(): Promise<void> {
    op.aoStatus({ estado: 'carregando' });
    const { env, pipeline } = await import('@huggingface/transformers');
    env.cacheDir = op.dirModelos;
    // Cada arquivo do modelo informa o próprio progresso; mostramos o do maior (o .onnx).
    const total = new Map<string, number>();
    const carregados = new Map<string, number>();
    let ultimoPct = -1;
    const r = await pipeline('automatic-speech-recognition', MODELO_WHISPER, {
      dtype: 'q8',
      device: 'cpu',
      progress_callback: (p: { status?: string; file?: string; progress?: number; loaded?: number; total?: number }) => {
        if (p.status !== 'progress' || !p.file?.endsWith('.onnx') || typeof p.total !== 'number' || typeof p.loaded !== 'number') return;
        total.set(p.file, p.total);
        // Soma o que já veio dos arquivos .onnx que começaram a baixar (os outros, de poucos KB, não pesam).
        carregados.set(p.file, p.loaded);
        const tudo = [...total.values()].reduce((a, b) => a + b, 0);
        const veio = [...carregados.values()].reduce((a, b) => a + b, 0);
        const pct = Math.min(100, Math.round((veio / Math.max(1, tudo)) * 100));
        if (pct !== ultimoPct) {
          ultimoPct = pct;
          op.aoStatus({ estado: 'baixando', pct });
        }
      },
    });
    reconhecedor = r as unknown as ReconhecedorLike;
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
          log(`[fala] Whisper não carregou: ${resumoSeguroDeErro(erro)}`);
          op.aoStatus({ estado: 'indisponivel' });
        })
        .finally(() => {
          carregando = null;
        });
      return carregando;
    },

    reconhecer(amostras) {
      // Uma inferência de cada vez, como no Kokoro.
      const tarefa = fila.then(async () => {
        if (!reconhecedor) throw new Error('Whisper não está pronto');
        const saida = await reconhecedor(amostras, { chunk_length_s: 30, return_timestamps: false });
        const texto = Array.isArray(saida) ? saida.map((s) => s.text).join(' ') : saida.text;
        return texto.trim();
      });
      fila = tarefa.catch(() => undefined);
      return tarefa;
    },
  };
}
