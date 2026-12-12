import { z } from 'zod';
import type { RespostaTutor, Trecho as TrechoTipo } from '../../shared/tipos';

/** Limite de caracteres da entrada do usuário (frase ou pergunta curta). */
export const LIMITE_ENTRADA = 500;

/**
 * Esquema enviado à API (saída estruturada). Fica simples de propósito: restrições de
 * tamanho não entram aqui, ficam na validação local logo abaixo.
 */
export const TrechoApi = z.object({
  en: z.string(),
  pt: z.string(),
  nota: z.string().optional(),
  silaba_forte: z.string().optional(),
  dica_br: z.string().optional(),
});

export const EsquemaSaidaApi = z.object({
  entrada_idioma: z.enum(['en', 'pt']),
  frase_en: z.string(),
  traducao_pt: z.string(),
  trechos: z.array(TrechoApi),
  exemplos: z.array(
    z.object({
      en: z.string(),
      pt: z.string(),
    }),
  ),
});

const texto = z.string().transform((s) => s.replace(/\s+/g, ' ').trim()).pipe(z.string().min(1).max(600));

/** Texto opcional: junta espaços, corta no limite e vira `undefined` se ficar vazio. */
const opcional = (max: number) =>
  z
    .string()
    .optional()
    .transform((s) => {
      const limpo = s?.replace(/\s+/g, ' ').trim();
      return limpo ? limpo.slice(0, max) : undefined;
    });

export const Trecho = z.object({
  en: texto,
  pt: texto,
  nota: opcional(300),
  silaba_forte: opcional(80),
  dica_br: opcional(200),
});

/** Só leva os campos opcionais que existem (nada de chave com `undefined`). */
export function trechoLimpo(t: z.infer<typeof Trecho>): TrechoTipo {
  return {
    en: t.en,
    pt: t.pt,
    ...(t.nota ? { nota: t.nota } : {}),
    ...(t.silaba_forte ? { silaba_forte: t.silaba_forte } : {}),
    ...(t.dica_br ? { dica_br: t.dica_br } : {}),
  };
}

export { texto as textoValidado };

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

/** Compara textos sem se importar com caixa, acento, pontuação nem espaços. */
export function chaveDeComparacao(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/**
 * Tira o trecho que é igual à frase inteira (quando a frase é curta o modelo às vezes a repete
 * como um "pedaço"). Só age quando há 2 ou mais trechos, e nunca deixa a lista vazia: se todos
 * forem iguais à frase, devolve a lista como veio.
 */
export function removerTrechoIgualAFrase<T extends { en: string }>(trechos: T[], fraseEn: string): T[] {
  const frase = chaveDeComparacao(fraseEn);
  const sobram = trechos.filter((t) => chaveDeComparacao(t.en) !== frase);
  return trechos.length >= 2 && sobram.length >= 1 ? sobram : trechos;
}

/** Valida e normaliza a resposta bruta do modelo. Devolve null se não servir. */
export function validarResposta(bruto: unknown): RespostaTutor | null {
  const r = RespostaValidada.safeParse(bruto);
  if (!r.success) return null;
  const v = r.data;
  return {
    entrada_idioma: v.entrada_idioma,
    frase_en: v.frase_en,
    traducao_pt: v.traducao_pt,
    trechos: removerTrechoIgualAFrase(v.trechos.map(trechoLimpo), v.frase_en).slice(0, MAX_TRECHOS),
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
