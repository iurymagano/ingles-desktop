import type { ItemPalavra } from '../../shared/tipos';
import { chaveDoTermo } from '../../shared/texto';
import { api } from '../comum/api';

type Ouvinte = (itens: readonly ItemPalavra[]) => void;

/** Lista de palavras salvas, sempre igual à do processo principal. */
class StorePalavras {
  private lista: ItemPalavra[] = [];
  private readonly ouvintes = new Set<Ouvinte>();

  get itens(): readonly ItemPalavra[] {
    return this.lista;
  }

  aoMudar(cb: Ouvinte): void {
    this.ouvintes.add(cb);
  }

  private definir(itens: ItemPalavra[]): void {
    this.lista = itens;
    for (const cb of this.ouvintes) cb(itens);
  }

  async iniciar(): Promise<void> {
    api.palavras.aoMudar((itens) => this.definir(itens));
    this.definir(await api.palavras.listar());
  }

  async recarregar(): Promise<void> {
    this.definir(await api.palavras.listar());
  }

  porTermo(termo: string): ItemPalavra | undefined {
    const k = chaveDoTermo(termo);
    return this.lista.find((i) => chaveDoTermo(i.termo) === k);
  }
}

export const palavras = new StorePalavras();
