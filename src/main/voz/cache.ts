import { createHash } from 'node:crypto';

/** Cache em memória (LRU simples) das vozes já geradas, por (motor, voz, velocidade, texto). */
export class CacheVoz<T> {
  private readonly mapa = new Map<string, { valor: T; bytes: number }>();
  private bytesTotal = 0;

  constructor(
    private readonly maxItens = 64,
    private readonly maxBytes = 48 * 1024 * 1024,
  ) {}

  static chave(motor: string, voz: string, velocidade: number, texto: string): string {
    return createHash('sha1').update(`${motor}\u0000${voz}\u0000${velocidade.toFixed(2)}\u0000${texto}`).digest('hex');
  }

  obter(chave: string): T | undefined {
    const e = this.mapa.get(chave);
    if (!e) return undefined;
    this.mapa.delete(chave);
    this.mapa.set(chave, e); // mais recente por último
    return e.valor;
  }

  guardar(chave: string, valor: T, bytes: number): void {
    const antigo = this.mapa.get(chave);
    if (antigo) {
      this.bytesTotal -= antigo.bytes;
      this.mapa.delete(chave);
    }
    this.mapa.set(chave, { valor, bytes });
    this.bytesTotal += bytes;
    while (this.mapa.size > this.maxItens || this.bytesTotal > this.maxBytes) {
      const primeira = this.mapa.keys().next();
      if (primeira.done) break;
      const removido = this.mapa.get(primeira.value);
      this.bytesTotal -= removido?.bytes ?? 0;
      this.mapa.delete(primeira.value);
    }
  }

  get tamanho(): number {
    return this.mapa.size;
  }
}
