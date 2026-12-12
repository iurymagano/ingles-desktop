import { join } from 'node:path';
import { escreverJsonAtomico, lerJson } from './arquivos';
import type { Ponto, Retangulo } from './geometria';

export interface EstadoJanelas {
  versao: 1;
  chat: Retangulo | null;
  bolinha: Ponto | null;
  modoBolinha: boolean;
  sempreNoTopo: boolean;
}

const PADRAO: EstadoJanelas = { versao: 1, chat: null, bolinha: null, modoBolinha: false, sempreNoTopo: true };

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function retangulo(v: unknown): Retangulo | null {
  const o = v as Record<string, unknown> | null;
  return o && num(o.x) && num(o.y) && num(o.width) && num(o.height) && o.width > 100 && o.height > 100
    ? { x: o.x, y: o.y, width: o.width, height: o.height }
    : null;
}

function ponto(v: unknown): Ponto | null {
  const o = v as Record<string, unknown> | null;
  return o && num(o.x) && num(o.y) ? { x: o.x, y: o.y } : null;
}

/** Posição das janelas e dos dois interruptores, lembrados entre aberturas. */
export class ArmazemJanelas {
  private readonly arquivo: string;
  private estado: EstadoJanelas;
  private timer: NodeJS.Timeout | null = null;

  constructor(dir: string) {
    this.arquivo = join(dir, 'janelas.json');
    const bruto = lerJson(this.arquivo) as Record<string, unknown> | null;
    this.estado = {
      versao: 1,
      chat: retangulo(bruto?.chat),
      bolinha: ponto(bruto?.bolinha),
      modoBolinha: bruto?.modoBolinha === true,
      sempreNoTopo: bruto?.sempreNoTopo !== false,
    };
    if (!bruto) this.estado = { ...PADRAO };
  }

  get dados(): Readonly<EstadoJanelas> {
    return this.estado;
  }

  atualizar(parcial: Partial<Omit<EstadoJanelas, 'versao'>>, imediato = false): void {
    this.estado = { ...this.estado, ...parcial };
    if (imediato) {
      this.gravar();
      return;
    }
    // mover/redimensionar dispara muitos eventos: junta numa gravação só
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.gravar(), 400);
  }

  gravar(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    try {
      escreverJsonAtomico(this.arquivo, this.estado);
    } catch {
      /* sem permissão de escrita: perde só a posição lembrada */
    }
  }
}
