import type { ConfigPublica, PreferenciasEditaveis } from '../../shared/tipos';
import { api } from './api';

type Ouvinte = (c: ConfigPublica) => void;

/**
 * Cópia da configuração pública no renderer, sincronizada com o main. Os controles pequenos
 * (velocidade, pausa) leem e gravam por aqui, e as Preferências veem a mudança na hora.
 */
class ConfigStore {
  private atual: ConfigPublica | null = null;
  private iniciou: Promise<void> | null = null;
  private readonly ouvintes = new Set<Ouvinte>();

  get dados(): ConfigPublica | null {
    return this.atual;
  }

  /** Chame antes de usar `dados`; pode ser chamada várias vezes. */
  garantir(): Promise<void> {
    this.iniciou ??= (async () => {
      api.config.aoMudar((c) => this.aplicar(c));
      this.aplicar(await api.config.obter());
    })();
    return this.iniciou;
  }

  aoMudar(cb: Ouvinte): () => void {
    this.ouvintes.add(cb);
    if (this.atual) cb(this.atual);
    void this.garantir();
    return () => this.ouvintes.delete(cb);
  }

  async salvar(parcial: Partial<PreferenciasEditaveis>): Promise<void> {
    this.aplicar(await api.config.salvar(parcial));
  }

  private aplicar(c: ConfigPublica): void {
    this.atual = c;
    for (const cb of this.ouvintes) cb(c);
  }
}

export const configStore = new ConfigStore();
