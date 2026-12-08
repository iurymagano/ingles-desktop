import { MAX_AMOSTRAS_FALA, nivelRms } from '../../shared/audio-pcm';
import type { ResultadoFala, StatusFala } from '../../shared/tipos';
import { resumoSeguroDeErro } from '../tutor/sanitizar';
import type { MotorWhisper } from './whisper';

/** Texto que a fala falsa "ouve" quando ninguém definiu outro. */
export const TEXTO_FALA_FALSA_PADRAO = 'nice to meet you';

/** `INGLES_FALA=falsa` troca o Whisper por um reconhecedor de mentira (testes sem modelo e sem microfone). */
export function falaFalsaAtiva(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.INGLES_FALA === 'falsa';
}

export interface DepsFala {
  whisper: MotorWhisper;
  env?: NodeJS.ProcessEnv;
  aoStatus?: (s: StatusFala) => void;
  log?: (linha: string) => void;
}

/** Abaixo disto (volume médio) a gravação é tratada como silêncio e nem vai para o modelo. */
const NIVEL_SILENCIO = 0.0008;

/**
 * Reconhecimento de fala em inglês para o treino de pronúncia. O áudio chega do renderer já em
 * PCM 16 kHz, é reconhecido no próprio computador e nunca é gravado em disco nem enviado a lugar nenhum.
 */
export class ServicoFala {
  private readonly env: NodeJS.ProcessEnv;
  private readonly log: (l: string) => void;
  private textoFalso: string;

  constructor(private readonly deps: DepsFala) {
    this.env = deps.env ?? process.env;
    this.log = deps.log ?? ((l) => console.error(l));
    this.textoFalso = this.env.INGLES_FALA_TEXTO ?? TEXTO_FALA_FALSA_PADRAO;
  }

  /** Só nos testes: muda o que a fala falsa devolve. */
  definirTextoFalso(texto: string): void {
    this.textoFalso = texto;
  }

  /** Começa a baixar/carregar o modelo (o clique no microfone chama isto, para baixar enquanto a pessoa fala). */
  preparar(): StatusFala {
    if (falaFalsaAtiva(this.env)) return { estado: 'pronta' };
    void this.deps.whisper.preparar();
    return this.status();
  }

  status(): StatusFala {
    if (falaFalsaAtiva(this.env)) return { estado: 'pronta' };
    switch (this.deps.whisper.estado()) {
      case 'pronto':
        return { estado: 'pronta' };
      case 'falhou':
        return { estado: 'indisponivel' };
      default:
        return { estado: 'carregando' };
    }
  }

  async reconhecer(amostras: Float32Array): Promise<ResultadoFala> {
    const inicio = Date.now();
    if (amostras.length === 0 || amostras.length > MAX_AMOSTRAS_FALA) {
      return { ok: false, mensagem: 'A gravação veio vazia ou longa demais. Tente de novo.' };
    }
    if (falaFalsaAtiva(this.env)) return { ok: true, texto: this.textoFalso, ms: Date.now() - inicio };
    if (nivelRms(amostras) < NIVEL_SILENCIO) {
      return { ok: false, mensagem: 'Não ouvi nada. Confira o microfone e fale mais perto.' };
    }
    try {
      await this.deps.whisper.preparar();
      if (this.deps.whisper.estado() !== 'pronto') {
        return { ok: false, mensagem: 'O reconhecimento de fala não carregou. Confira a internet (o modelo baixa uma vez) e tente de novo.' };
      }
      const texto = await this.deps.whisper.reconhecer(amostras);
      return { ok: true, texto, ms: Date.now() - inicio };
    } catch (erro) {
      this.log(`[fala] erro ao reconhecer: ${resumoSeguroDeErro(erro)}`);
      return { ok: false, mensagem: 'Não consegui reconhecer a fala. Tente de novo.' };
    }
  }
}
