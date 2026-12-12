import type { ConfigMain } from '../config';
import type { MotorVoz, PayloadVoz, StatusVoz } from '../../shared/tipos';
import { resumoSeguroDeErro } from '../tutor/sanitizar';
import { CacheVoz } from './cache';
import { montarCadeia } from './escolha';
import { type CredenciaisFish, sintetizarFish } from './fish';
import type { MotorKokoro } from './kokoro';
import { VozNativa } from './nativo';
import { wavSilencioso } from './wav';

interface Audio {
  motor: 'kokoro' | 'fish' | 'falsa';
  mime: string;
  dados: Uint8Array;
}

export interface DepsVoz {
  config: ConfigMain;
  kokoro: MotorKokoro;
  fish?: (texto: string, cred: CredenciaisFish) => Promise<Buffer | null>;
  nativa?: VozNativa;
  env?: NodeJS.ProcessEnv;
  log?: (linha: string) => void;
  /** Para a janela mostrar "baixando voz...". */
  aoStatus?: (s: StatusVoz) => void;
}

export function vozFalsaAtiva(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.INGLES_VOZ === 'falsa';
}

/**
 * Orquestra a cadeia de voz em inglês: Kokoro local, Fish (opcional) e voz do sistema, com cache.
 * O áudio é gerado aqui no main; o renderer só toca.
 */
export class ServicoVoz {
  private readonly cache = new CacheVoz<Audio>();
  private readonly fish: NonNullable<DepsVoz['fish']>;
  private readonly nativa: VozNativa;
  private readonly env: NodeJS.ProcessEnv;
  private readonly log: (l: string) => void;

  constructor(private readonly deps: DepsVoz) {
    this.fish = deps.fish ?? ((t, c) => sintetizarFish(t, c, { log: deps.log }));
    this.nativa = deps.nativa ?? new VozNativa();
    this.env = deps.env ?? process.env;
    this.log = deps.log ?? ((l) => console.error(l));
  }

  /** Começa a baixar/carregar o Kokoro sem esperar, para a primeira fala já sair natural. */
  preaquecer(): void {
    if (vozFalsaAtiva(this.env)) return;
    const pref = this.deps.config.voz;
    if (pref === 'sistema') return;
    void this.deps.kokoro.preparar();
  }

  private credenciaisFish(): CredenciaisFish | null {
    const chave = this.deps.config.obterFishChave();
    const voiceId = this.deps.config.obterFishVoiceId();
    return chave && voiceId ? { chave, voiceId } : null;
  }

  private guardarMotor(m: MotorVoz): void {
    this.deps.config.registrarMotor(m);
  }

  async falar(textoBruto: string): Promise<PayloadVoz> {
    const texto = textoBruto.replace(/\s+/g, ' ').trim().slice(0, 1200);
    if (!texto) return { tipo: 'erro', mensagem: 'Não há texto para falar.' };
    const velocidade = this.deps.config.velocidade;

    if (vozFalsaAtiva(this.env)) {
      this.guardarMotor('falsa');
      return { tipo: 'audio', motor: 'falsa', mime: 'audio/wav', dados: wavSilencioso(0.6), velocidadeReproducao: velocidade };
    }

    const fishCred = this.credenciaisFish();
    const cadeia = montarCadeia({ preferencia: this.deps.config.voz, temFish: fishCred !== null });

    for (const etapa of cadeia) {
      if (etapa === 'kokoro') {
        const audio = await this.tentarKokoro(texto, velocidade);
        if (audio) return this.comoPayload(audio, 1);
      } else if (etapa === 'fish' && fishCred) {
        const audio = await this.tentarFish(texto, fishCred);
        if (audio) return this.comoPayload(audio, velocidade);
      } else if (etapa === 'sistema') {
        return { tipo: 'sistema', velocidade };
      }
    }
    return { tipo: 'sistema', velocidade };
  }

  private comoPayload(a: Audio, velocidadeReproducao: number): PayloadVoz {
    this.guardarMotor(a.motor);
    return { tipo: 'audio', motor: a.motor, mime: a.mime, dados: a.dados, velocidadeReproducao };
  }

  private async tentarKokoro(texto: string, velocidade: number): Promise<Audio | null> {
    const { kokoro, config } = this.deps;
    const voz = config.vozKokoro;
    const chave = CacheVoz.chave('kokoro', voz, velocidade, texto);
    const guardado = this.cache.obter(chave);
    if (guardado) return guardado;

    if (kokoro.estado() !== 'pronto') {
      // Ainda baixando/carregando: segue para a próxima voz agora e deixa o Kokoro terminar sozinho.
      void kokoro.preparar();
      return null;
    }
    try {
      const wav = await kokoro.sintetizar(texto, voz, velocidade);
      const audio: Audio = { motor: 'kokoro', mime: 'audio/wav', dados: new Uint8Array(wav) };
      this.cache.guardar(chave, audio, wav.length);
      return audio;
    } catch (erro) {
      this.log(`[voz] Kokoro falhou ao falar: ${resumoSeguroDeErro(erro)}`);
      return null;
    }
  }

  private async tentarFish(texto: string, cred: CredenciaisFish): Promise<Audio | null> {
    const chave = CacheVoz.chave('fish', cred.voiceId, 1, texto);
    const guardado = this.cache.obter(chave);
    if (guardado) return guardado;
    const mp3 = await this.fish(texto, cred);
    if (!mp3) return null;
    const audio: Audio = { motor: 'fish', mime: 'audio/mpeg', dados: new Uint8Array(mp3) };
    this.cache.guardar(chave, audio, mp3.length);
    return audio;
  }

  /** Último recurso quando o navegador não tem voz em inglês: comando do sistema. */
  async falarNativo(texto: string): Promise<PayloadVoz> {
    const limpo = texto.replace(/\s+/g, ' ').trim().slice(0, 1200);
    if (!limpo) return { tipo: 'erro', mensagem: 'Não há texto para falar.' };
    const r = await this.nativa.falar(limpo, this.deps.config.velocidade);
    if (!r) return { tipo: 'erro', mensagem: 'Este computador não tem uma voz em inglês disponível.' };
    this.guardarMotor(r.motor);
    return { tipo: 'nativo', motor: r.motor };
  }

  parar(): void {
    this.nativa.parar();
  }
}
