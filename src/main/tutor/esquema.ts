import { z } from 'zod';
import type { RespostaTutor } from '../../shared/tipos';

/** Limite de caracteres da entrada do usuário (frase ou pergunta curta). */
export const LIMITE_ENTRADA = 500;

/**
 * Esquema enviado à API (saída estruturada). Fica simples de propósito: restrições de
 * tamanho não entram aqui, ficam na validação local logo abaixo.
 */
export const EsquemaSaidaApi = z.object({
  entrada_idioma: z.enum(['en', 'pt']),
  frase_en: z.string(),
  traducao_pt: z.string(),
  trechos: z.array(
    z.object({
      en: z.string(),
      pt: z.string(),
      nota: z.string().optional(),
    }),
  ),
  exemplos: z.array(
    z.object({
      en: z.string(),
      pt: z.string(),
    }),
  ),
});

const texto = z.string().transform((s) => s.replace(/\s+/g, ' ').trim()).pipe(z.string().min(1).max(600));

const Trecho = z.object({
  en: texto,
  pt: texto,
  nota: z
    .string()
    .optional()
    .transform((s) => {
      const limpo = s?.replace(/\s+/g, ' ').trim();
      return limpo ? limpo.slice(0, 300) : undefined;
    }),
});

const Exemplo = z.object({ en: texto, pt: texto });

/** Validação local, mais rígida que o esquema da API. */
export const RespostaValidada = z.object({
  entrada_idioma: z.enum(['en', 'pt']),
  frase_en: texto,
  traducao_pt: texto,
  trechos: z.array(Trecho).max(12),
  exemplos: z.array(Exemplo).max(6),
});

export const MAX_TRECHOS = 8;
export const MAX_EXEMPLOS = 3;

/** Valida e normaliza a resposta bruta do modelo. Devolve null se não servir. */
export function validarResposta(bruto: unknown): RespostaTutor | null {
  const r = RespostaValidada.safeParse(bruto);
  if (!r.success) return null;
  const v = r.data;
  return {
    entrada_idioma: v.entrada_idioma,
    frase_en: v.frase_en,
    traducao_pt: v.traducao_pt,
    trechos: v.trechos.slice(0, MAX_TRECHOS).map((t) => (t.nota ? { en: t.en, pt: t.pt, nota: t.nota } : { en: t.en, pt: t.pt })),
    exemplos: v.exemplos.slice(0, MAX_EXEMPLOS),
  };
}

/** Normaliza a entrada do usuário. Devolve null se estiver vazia ou grande demais. */
export function normalizarEntrada(entrada: unknown): string | null {
  if (typeof entrada !== 'string') return null;
  const limpo = entrada.replace(/\s+/g, ' ').trim();
  if (!limpo || limpo.length > LIMITE_ENTRADA) return null;
  return limpo;
}
