import { randomUUID } from 'node:crypto';
import { copyFileSync, existsSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { aplicarResposta, dadosDePalavraNova, dataLocal, normalizarRevisao } from '../shared/revisao';
import { chaveDoTermo, filtrarPalavras } from '../shared/texto';
import type { ItemPalavra, NovaPalavra, RespostaRevisao, ResultadoSalvar } from '../shared/tipos';
import { escreverJsonAtomico, lerJson } from './arquivos';

const LIMITES = { termo: 200, traducao: 300, fraseOrigem: 600 };
/** Versão do arquivo: 1 não tinha a agenda de revisão; 2 guarda `revisao` em cada palavra. */
const VERSAO_ARQUIVO = 2;

function limpar(s: unknown, max: number): string {
  return typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

function itemValido(bruto: unknown, hoje: string): ItemPalavra | null {
  if (typeof bruto !== 'object' || bruto === null) return null;
  const o = bruto as Record<string, unknown>;
  const termo = limpar(o.termo, LIMITES.termo);
  const traducao = limpar(o.traducao, LIMITES.traducao);
  if (!termo || !traducao) return null;
  const id = typeof o.id === 'string' && o.id ? o.id : randomUUID();
  const criadoEm = typeof o.criadoEm === 'string' && !Number.isNaN(Date.parse(o.criadoEm)) ? o.criadoEm : new Date(0).toISOString();
  return { id, termo, traducao, fraseOrigem: limpar(o.fraseOrigem, LIMITES.fraseOrigem), criadoEm, revisao: normalizarRevisao(o.revisao, hoje) };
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

  /** O dia de hoje, no horário local. */
  private hoje(): string {
    return dataLocal(this.agora());
  }

  /**
   * Lê o arquivo. Se estiver corrompido, guarda uma cópia ao lado e começa vazio, sem perder o original.
   * Arquivo da versão 1 (sem agenda de revisão) é migrado: guarda-se uma cópia do original e cada
   * palavra ganha a agenda de "vence hoje", sem perder nenhuma.
   */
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
    const hoje = this.hoje();
    for (const bruto of lista) {
      const item = itemValido(bruto, hoje);
      if (!item) continue;
      const k = chaveDoTermo(item.termo);
      if (!k || vistos.has(k)) continue;
      vistos.add(k);
      itens.push(item);
    }
    this.itens = itens;
    const versao = (bruto as { versao?: unknown }).versao;
    if (versao !== VERSAO_ARQUIVO) this.migrar(versao);
  }

  private migrar(versaoAntiga: unknown): void {
    try {
      const copia = join(this.dir, `palavras.v${typeof versaoAntiga === 'number' ? versaoAntiga : 1}.json`);
      if (!existsSync(copia)) copyFileSync(this.arquivo, copia);
      escreverJsonAtomico(this.arquivo, { versao: VERSAO_ARQUIVO, itens: this.itens });
    } catch {
      /* sem permissão para gravar: a lista segue em memória e a migração roda de novo na próxima abertura */
    }
  }

  aoAlterar(cb: (itens: ItemPalavra[]) => void): void {
    this.aoMudar = cb;
  }

  private persistir(): void {
    escreverJsonAtomico(this.arquivo, { versao: VERSAO_ARQUIVO, itens: this.itens });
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

  /** Cria o item (sem gravar). Devolve o que já existia se o termo for repetido. */
  private criar(nova: NovaPalavra): ResultadoSalvar {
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
      revisao: dadosDePalavraNova(this.hoje()),
    };
    this.itens = [item, ...this.itens];
    return { adicionado: true, item };
  }

  salvar(nova: NovaPalavra): ResultadoSalvar {
    const r = this.criar(nova);
    if (r.adicionado) this.persistir();
    return r;
  }

  /**
   * Salvamento automático: guarda de uma vez os trechos de uma explicação, sem duplicar (ignora
   * caixa e espaços) e sem parar por causa de um trecho inválido. Uma gravação só. Devolve quantos entraram.
   */
  salvarLote(fraseOrigem: string, trechos: ReadonlyArray<{ termo: string; traducao: string }>): number {
    let novos = 0;
    for (const t of trechos) {
      try {
        if (this.criar({ termo: t.termo, traducao: t.traducao, fraseOrigem }).adicionado) novos++;
      } catch {
        /* trecho vazio: segue com os outros */
      }
    }
    if (novos > 0) this.persistir();
    return novos;
  }

  /** Registra a resposta da revisão e grava a nova agenda. Devolve null se a palavra não existe mais. */
  revisar(id: string, resposta: RespostaRevisao): ItemPalavra | null {
    const i = this.itens.findIndex((p) => p.id === id);
    const atual = this.itens[i];
    if (!atual) return null;
    const novo: ItemPalavra = { ...atual, revisao: aplicarResposta(atual.revisao, resposta, this.hoje()) };
    this.itens = this.itens.map((p, j) => (j === i ? novo : p));
    this.persistir();
    return novo;
  }

  remover(id: string): boolean {
    const antes = this.itens.length;
    this.itens = this.itens.filter((i) => i.id !== id);
    if (this.itens.length === antes) return false;
    this.persistir();
    return true;
  }
}
