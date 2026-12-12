import type { PedidoConversa, ResultadoConversa, ResultadoCorrecao, ResultadoTutor } from '../app-compartilhado';

/**
 * O tutor de inglês. `modelo` é o que o servidor escolheu pelo plano (planos.ts); o tutor falso o ignora.
 * Entradas já chegam validadas (o servidor valida antes de contar o pedido).
 */
export interface Tutor {
  explicar(texto: string, modelo: string): Promise<ResultadoTutor>;
  conversar(pedido: PedidoConversa, modelo: string): Promise<ResultadoConversa>;
  corrigir(texto: string, modelo: string): Promise<ResultadoCorrecao>;
}
