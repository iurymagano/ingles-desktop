import { randomUUID } from 'node:crypto';
import { existsSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { chaveDoTermo, filtrarPalavras } from '../shared/texto';
import type { ItemPalavra, NovaPalavra, ResultadoSalvar } from '../shared/tipos';
import { escreverJsonAtomico, lerJson } from './arquivos';

const LIMITES = { termo: 200, traducao: 300, fraseOrigem: 600 };

function limpar(s: unknown, max: number): string {
  return typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

function itemValido(bruto: unknown): ItemPalavra | null {
  if (typeof bruto !== 'object' || bruto === null) return null;
  const o = bruto as Record<string, unknown>;
  const termo = limpar(o.termo, LIMITES.termo);
  const traducao = limpar(o.traducao, LIMITES.traducao);
  if (!termo || !traducao) return null;
  const id = typeof o.id === 'string' && o.id ? o.id : randomUUID();
  const criadoEm = typeof o.criadoEm === 'string' && !Number.isNaN(Date.parse(o.criadoEm)) ? o.criadoEm : new Date(0).toISOString();
  return { id, termo, traducao, fraseOrigem: limpar(o.fraseOrigem, LIMITES.fraseOrigem), criadoEm };
}

export class RepositorioPalavras {
  private readonly arquivo: string;
  private itens: ItemPalavra[] = [];
  private aoMudar: ((itens: ItemPalavra[]) => void) | null = null;

  constructor(
    private readonly dir: string,
    private readonly agora: () => Date = () => new Date(),
  ) {
    this.arquivo = join(dir, 'palavras.json');
    this.carregar();
  }

  /** Lê o arquivo. Se estiver corrompido, guarda uma cópia ao lado e começa vazio, sem perder o original. */
  private carregar(): void {
    if (!existsSync(this.arquivo)) {
      this.itens = [];
      return;
    }
    const bruto = lerJson(this.arquivo);
    const lista = typeof bruto === 'object' && bruto !== null ? (bruto as { itens?: unknown }).itens : undefined;
    if (!Array.isArray(lista)) {
      try {
        renameSync(this.arquivo, join(this.dir, `palavras.corrompido-${this.agora().getTime()}.json`));
      } catch {
        /* sem permissão: segue vazio mesmo assim */
      }
      this.itens = [];
      return;
    }
    const vistos = new Set<string>();
    const itens: ItemPalavra[] = [];
    for (const bruto of lista) {
      const item = itemValido(bruto);
      if (!item) continue;
      const k = chaveDoTermo(item.termo);
      if (!k || vistos.has(k)) continue;
      vistos.add(k);
      itens.push(item);
    }
    this.itens = itens;
  }

  aoAlterar(cb: (itens: ItemPalavra[]) => void): void {
    this.aoMudar = cb;
  }

  private persistir(): void {
    escreverJsonAtomico(this.arquivo, { versao: 1, itens: this.itens });
    this.aoMudar?.(this.listar());
  }

  /** Mais recentes primeiro. */
  listar(): ItemPalavra[] {
    return [...this.itens];
  }

  buscar(consulta: string): ItemPalavra[] {
    return filtrarPalavras(this.itens, consulta);
  }

  existe(termo: string): boolean {
    const k = chaveDoTermo(termo);
    return this.itens.some((i) => chaveDoTermo(i.termo) === k);
  }

  salvar(nova: NovaPalavra): ResultadoSalvar {
    const termo = limpar(nova.termo, LIMITES.termo);
    const traducao = limpar(nova.traducao, LIMITES.traducao);
    if (!termo || !traducao || !chaveDoTermo(termo)) throw new Error('Palavra inválida: termo e tradução são obrigatórios.');
    const k = chaveDoTermo(termo);
    const existente = this.itens.find((i) => chaveDoTermo(i.termo) === k);
    if (existente) return { adicionado: false, item: existente };
    const item: ItemPalavra = {
      id: randomUUID(),
      termo,
      traducao,
      fraseOrigem: limpar(nova.fraseOrigem, LIMITES.fraseOrigem),
      criadoEm: this.agora().toISOString(),
    };
    this.itens = [item, ...this.itens];
    this.persistir();
    return { adicionado: true, item };
  }

  remover(id: string): boolean {
    const antes = this.itens.length;
    this.itens = this.itens.filter((i) => i.id !== id);
    if (this.itens.length === antes) return false;
    this.persistir();
    return true;
  }
}
