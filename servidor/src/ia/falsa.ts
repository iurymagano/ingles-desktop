import { conversarFalso, corrigirFalso, perguntarFalso } from '../app-compartilhado';
import type { Tutor } from './interface';

/** Tutor do modo local e dos testes: as mesmas respostas fixas do app em INGLES_TUTOR=falso. Sem rede, sem chave. */
export const tutorFalso: Tutor = {
  explicar: (texto) => perguntarFalso(texto),
  conversar: (pedido) => conversarFalso(pedido),
  corrigir: (texto) => corrigirFalso(texto),
};
