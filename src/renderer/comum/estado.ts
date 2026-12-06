import type { EstadoApp } from '../../shared/tipos';
import { api } from './api';
import { player } from './audio';

type Ouvinte = (e: EstadoApp) => void;

/** Estado do app (bolinha, sempre no topo, sistema, material da janela) sincronizado com o main. */
class Estado {
  private atual: EstadoApp | null = null;
  private readonly ouvintes = new Set<Ouvinte>();

  get dados(): EstadoApp | null {
    return this.atual;
  }

  aoMudar(cb: Ouvinte): void {
    this.ouvintes.add(cb);
    if (this.atual) cb(this.atual);
  }

  private aplicar(e: EstadoApp): void {
    this.atual = e;
    const raiz = document.documentElement;
    raiz.dataset.material = e.material;
    raiz.dataset.plataforma = e.plataforma;
    player.plataforma = e.plataforma;
    for (const cb of this.ouvintes) cb(e);
  }

  async iniciar(): Promise<void> {
    api.estado.aoMudar((e) => this.aplicar(e));
    this.aplicar(await api.estado.obter());
  }
}

export const estado = new Estado();
