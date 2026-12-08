import { LIMITE_GRAVACAO_S, MAX_AMOSTRAS_FALA, TAXA_FALA, juntarPedacos, nivelRms, reamostrar } from '../../shared/audio-pcm';

/** Por que a gravação não começou. */
export type MotivoErroGravacao = 'negado' | 'sem-microfone' | 'falhou';

export class ErroGravacao extends Error {
  constructor(readonly motivo: MotivoErroGravacao) {
    super(motivo);
    this.name = 'ErroGravacao';
  }
}

export interface Quadro {
  /** Volume médio do último pedaço, de 0 a 1. */
  nivel: number;
  /** Quanto já foi gravado. */
  segundos: number;
}

export interface OpcoesGravacao {
  aoQuadro(q: Quadro): void;
  /** Chamado uma vez quando bate o limite de duração; quem chamou decide parar. */
  aoLimite(): void;
}

export interface Gravacao {
  /** Encerra e devolve o áudio em PCM float mono a 16 kHz. */
  parar(): Float32Array;
  /** Encerra e joga o áudio fora. */
  cancelar(): void;
}

const TAMANHO_BLOCO = 4096;

function motivoDoErro(e: unknown): MotivoErroGravacao {
  const nome = e instanceof DOMException ? e.name : '';
  if (nome === 'NotAllowedError' || nome === 'SecurityError') return 'negado';
  if (nome === 'NotFoundError' || nome === 'OverconstrainedError' || nome === 'DevicesNotFoundError') return 'sem-microfone';
  return 'falhou';
}

/**
 * Liga o microfone e junta o som em memória. A captura usa ScriptProcessorNode porque a CSP do app
 * não deixa carregar script de blob (o AudioWorklet precisaria). O áudio nunca sai do renderer
 * a não ser pelo IPC `fala.reconhecer`, que o entrega ao reconhecimento local.
 */
export async function iniciarGravacao(op: OpcoesGravacao): Promise<Gravacao> {
  if (!navigator.mediaDevices?.getUserMedia) throw new ErroGravacao('sem-microfone');
  let fluxo: MediaStream;
  try {
    fluxo = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      video: false,
    });
  } catch (e) {
    throw new ErroGravacao(motivoDoErro(e));
  }

  let contexto: AudioContext;
  try {
    contexto = new AudioContext();
    await contexto.resume();
  } catch {
    for (const t of fluxo.getTracks()) t.stop();
    throw new ErroGravacao('falhou');
  }

  const taxa = contexto.sampleRate;
  const fonte = contexto.createMediaStreamSource(fluxo);
  const processador = contexto.createScriptProcessor(TAMANHO_BLOCO, 1, 1);
  // O processador só roda se estiver ligado ao destino; o ganho zero evita ouvir o próprio microfone.
  const mudo = contexto.createGain();
  mudo.gain.value = 0;

  const pedacos: Float32Array[] = [];
  let amostras = 0;
  let limiteAvisado = false;
  let ativo = true;

  processador.onaudioprocess = (e) => {
    if (!ativo) return;
    const bloco = e.inputBuffer.getChannelData(0).slice();
    pedacos.push(bloco);
    amostras += bloco.length;
    const segundos = amostras / taxa;
    op.aoQuadro({ nivel: nivelRms(bloco), segundos });
    if (!limiteAvisado && segundos >= LIMITE_GRAVACAO_S) {
      limiteAvisado = true;
      op.aoLimite();
    }
  };

  fonte.connect(processador);
  processador.connect(mudo);
  mudo.connect(contexto.destination);

  function encerrar(): void {
    if (!ativo) return;
    ativo = false;
    processador.onaudioprocess = null;
    try {
      fonte.disconnect();
      processador.disconnect();
      mudo.disconnect();
    } catch {
      // já desligado
    }
    for (const t of fluxo.getTracks()) t.stop();
    void contexto.close().catch(() => undefined);
  }

  return {
    parar(): Float32Array {
      encerrar();
      const bruto = juntarPedacos(pedacos, Math.ceil(taxa * LIMITE_GRAVACAO_S));
      const pronto = reamostrar(bruto, taxa, TAXA_FALA);
      return pronto.length > MAX_AMOSTRAS_FALA ? pronto.subarray(0, MAX_AMOSTRAS_FALA) : pronto;
    },
    cancelar(): void {
      encerrar();
      pedacos.length = 0;
    },
  };
}
