import { escolherVozNavegador } from '../../shared/vozes';
import type { MotorVoz, PayloadVoz } from '../../shared/tipos';
import { api } from './api';

export interface ResultadoAudio {
  resultado: 'ok' | 'cancelado' | 'erro';
  mensagem?: string;
}

type OuvinteId = (id: string | null) => void;

const ESPERA_VOZES_MS = 1200;

function vozesDoNavegador(): Promise<SpeechSynthesisVoice[]> {
  const ss = window.speechSynthesis;
  if (!ss) return Promise.resolve([]);
  const prontas = ss.getVoices();
  if (prontas.length > 0) return Promise.resolve(prontas);
  return new Promise((resolve) => {
    const fim = () => {
      clearTimeout(timer);
      ss.removeEventListener('voiceschanged', fim);
      resolve(ss.getVoices());
    };
    const timer = setTimeout(fim, ESPERA_VOZES_MS);
    ss.addEventListener('voiceschanged', fim);
  });
}

/**
 * Toca o áudio em inglês. Quem gera o som é o processo principal (Kokoro, Fish ou comando do
 * sistema); aqui só se reproduz o que ele devolve, ou se usa o speechSynthesis do navegador.
 * Só existe uma fala por vez: começar outra interrompe a anterior.
 */
class Player {
  private seq = 0;
  private idAtual: string | null = null;
  private encerrar: (() => void) | null = null;
  private readonly ouvintes = new Set<OuvinteId>();
  private readonly ouvintesMotor = new Set<(m: MotorVoz | null) => void>();
  private motorAtual: MotorVoz | null = null;
  plataforma = 'linux';

  get tocandoId(): string | null {
    return this.idAtual;
  }
  get motor(): MotorVoz | null {
    return this.motorAtual;
  }

  aoMudar(cb: OuvinteId): () => void {
    this.ouvintes.add(cb);
    return () => this.ouvintes.delete(cb);
  }

  aoMudarMotor(cb: (m: MotorVoz | null) => void): () => void {
    this.ouvintesMotor.add(cb);
    return () => this.ouvintesMotor.delete(cb);
  }

  private definirId(id: string | null): void {
    if (this.idAtual === id) return;
    this.idAtual = id;
    for (const cb of this.ouvintes) cb(id);
  }

  private definirMotor(m: MotorVoz): void {
    this.motorAtual = m;
    for (const cb of this.ouvintesMotor) cb(m);
  }

  parar(): void {
    this.seq++;
    const encerrar = this.encerrar;
    this.encerrar = null;
    encerrar?.();
    window.speechSynthesis?.cancel();
    void api.voz.parar();
    this.definirId(null);
  }

  async tocar(id: string, texto: string): Promise<ResultadoAudio> {
    this.parar();
    const meu = ++this.seq;
    this.definirId(id);
    try {
      const payload = await api.voz.falar(texto);
      if (meu !== this.seq) return { resultado: 'cancelado' };
      return await this.reproduzir(payload, texto, meu);
    } catch {
      return { resultado: 'erro', mensagem: 'Não consegui gerar o áudio agora. Tente de novo.' };
    } finally {
      if (meu === this.seq) this.definirId(null);
    }
  }

  private async reproduzir(payload: PayloadVoz, texto: string, meu: number): Promise<ResultadoAudio> {
    switch (payload.tipo) {
      case 'audio':
        return this.tocarArquivo(payload);
      case 'sistema':
        return this.tocarSistema(texto, payload.velocidade, meu);
      case 'nativo':
        // O processo principal já falou (e esperou terminar) com um comando do sistema.
        this.definirMotor(payload.motor);
        return { resultado: meu === this.seq ? 'ok' : 'cancelado' };
      case 'erro':
        return { resultado: 'erro', mensagem: payload.mensagem };
    }
  }

  private tocarArquivo(p: Extract<PayloadVoz, { tipo: 'audio' }>): Promise<ResultadoAudio> {
    return new Promise((resolve) => {
      const url = URL.createObjectURL(new Blob([p.dados as Uint8Array<ArrayBuffer>], { type: p.mime }));
      const audio = new Audio(url);
      audio.playbackRate = p.velocidadeReproducao > 0 ? p.velocidadeReproducao : 1;
      let acabou = false;
      const fim = (r: ResultadoAudio) => {
        if (acabou) return;
        acabou = true;
        audio.pause();
        audio.removeAttribute('src');
        URL.revokeObjectURL(url);
        this.encerrar = null;
        resolve(r);
      };
      this.encerrar = () => fim({ resultado: 'cancelado' });
      audio.addEventListener('ended', () => fim({ resultado: 'ok' }));
      audio.addEventListener('error', () => fim({ resultado: 'erro', mensagem: 'Não consegui tocar o áudio.' }));
      this.definirMotor(p.motor);
      audio.play().catch(() => fim({ resultado: 'erro', mensagem: 'Não consegui tocar o áudio.' }));
    });
  }

  private async tocarSistema(texto: string, velocidade: number, meu: number): Promise<ResultadoAudio> {
    const vozes = await vozesDoNavegador();
    if (meu !== this.seq) return { resultado: 'cancelado' };
    const voz = escolherVozNavegador(vozes, this.plataforma);
    if (!voz) {
      // Sem voz em inglês no navegador (comum no Linux): pede ao processo principal um comando do sistema.
      const r = await api.voz.falarNativo(texto);
      if (meu !== this.seq) return { resultado: 'cancelado' };
      if (r.tipo === 'nativo') {
        this.definirMotor(r.motor);
        return { resultado: 'ok' };
      }
      return { resultado: 'erro', mensagem: r.tipo === 'erro' ? r.mensagem : 'Este computador não tem uma voz em inglês.' };
    }
    return new Promise((resolve) => {
      const u = new SpeechSynthesisUtterance(texto);
      u.voice = voz;
      u.lang = voz.lang;
      u.rate = velocidade;
      let acabou = false;
      const fim = (r: ResultadoAudio) => {
        if (acabou) return;
        acabou = true;
        this.encerrar = null;
        resolve(r);
      };
      this.encerrar = () => fim({ resultado: 'cancelado' });
      u.onend = () => fim({ resultado: 'ok' });
      u.onerror = (e) =>
        fim(
          e.error === 'interrupted' || e.error === 'canceled'
            ? { resultado: 'cancelado' }
            : { resultado: 'erro', mensagem: 'A voz do sistema não conseguiu falar.' },
        );
      this.definirMotor('sistema');
      api.voz.registrarMotor('sistema');
      window.speechSynthesis.speak(u);
    });
  }
}

export const player = new Player();
