import { z } from 'zod';
import type { MensagemConversa, PedidoConversa, RespostaConversa, RespostaCorrecao, Tema } from '../../shared/tipos';
import { LIMITE_ENTRADA, Trecho, TrechoApi, textoValidado, trechoLimpo } from './esquema';

export const TEMAS: readonly Tema[] = ['livre', 'restaurante', 'trabalho', 'viagem'];

/** A API só recebe as últimas mensagens da conversa (a mais nova incluída). */
export const MAX_MENSAGENS_HISTORICO = 12;
export const MAX_TRECHOS_AJUDA = 6;
/** O texto a corrigir pode ser maior que uma frase (um e-mail curto, por exemplo). */
export const LIMITE_CORRECAO = 1000;

// ---- Conversa ----

/** Esquema enviado à API: simples, sem restrições de tamanho (elas ficam na validação local). */
export const EsquemaConversaApi = z.object({
  parceiro_en: z.string(),
  parceiro_pt: z.string(),
  correcao: z.object({ frase_en: z.string(), porque_pt: z.string() }).optional(),
  ajuda: z
    .object({
      frase_en: z.string(),
      traducao_pt: z.string(),
      trechos: z.array(TrechoApi),
    })
    .optional(),
});

const RespostaConversaValidada = z.object({
  parceiro_en: textoValidado,
  parceiro_pt: textoValidado,
  correcao: z.object({ frase_en: textoValidado, porque_pt: textoValidado }).optional(),
  ajuda: z
    .object({
      frase_en: textoValidado,
      traducao_pt: textoValidado,
      trechos: z.array(Trecho).max(12),
    })
    .optional(),
});

/**
 * Valida a resposta do parceiro. Uma correção ou ajuda malformada é descartada em vez de
 * derrubar a resposta inteira: o essencial é a fala do parceiro.
 */
export function validarConversa(bruto: unknown): RespostaConversa | null {
  if (typeof bruto !== 'object' || bruto === null) return null;
  const o = bruto as Record<string, unknown>;
  const base = z.object({ parceiro_en: textoValidado, parceiro_pt: textoValidado }).safeParse(o);
  if (!base.success) return null;
  const completa = RespostaConversaValidada.safeParse(o);
  const resposta: RespostaConversa = { parceiro_en: base.data.parceiro_en, parceiro_pt: base.data.parceiro_pt };
  if (completa.success) {
    const { correcao, ajuda } = completa.data;
    if (correcao) resposta.correcao = correcao;
    if (ajuda) resposta.ajuda = { ...ajuda, trechos: ajuda.trechos.map(trechoLimpo).slice(0, MAX_TRECHOS_AJUDA) };
  } else {
    // Valida cada parte separada para salvar a que estiver boa.
    const c = RespostaConversaValidada.shape.correcao.safeParse(o.correcao);
    if (c.success && c.data) resposta.correcao = c.data;
    const a = RespostaConversaValidada.shape.ajuda.safeParse(o.ajuda);
    if (a.success && a.data) {
      resposta.ajuda = { ...a.data, trechos: a.data.trechos.map(trechoLimpo).slice(0, MAX_TRECHOS_AJUDA) };
    }
  }
  // Quem escreve em português recebe ajuda; quem escreve em inglês recebe correção. Nunca os dois.
  if (resposta.ajuda && resposta.correcao) delete resposta.correcao;
  return resposta;
}

/** Normaliza o pedido vindo da tela. Devolve null se não servir. */
export function normalizarPedidoConversa(bruto: unknown): PedidoConversa | null {
  if (typeof bruto !== 'object' || bruto === null) return null;
  const o = bruto as Record<string, unknown>;
  const tema = TEMAS.find((t) => t === o.tema);
  if (!tema) return null;
  if (typeof o.mensagem !== 'string' || !Array.isArray(o.historico)) return null;
  const mensagem = o.mensagem.replace(/\s+/g, ' ').trim();
  if (mensagem.length > LIMITE_ENTRADA) return null;
  const historico: MensagemConversa[] = [];
  for (const m of o.historico) {
    if (typeof m !== 'object' || m === null) return null;
    const { papel, texto } = m as Record<string, unknown>;
    if ((papel !== 'aluno' && papel !== 'parceiro') || typeof texto !== 'string') return null;
    const limpo = texto.replace(/\s+/g, ' ').trim().slice(0, 600);
    if (limpo) historico.push({ papel, texto: limpo });
  }
  return { tema, historico, mensagem };
}

/** A conversa que vai para a API: as últimas mensagens, já com a nova no fim. */
export function mensagensParaApi(p: PedidoConversa): MensagemConversa[] {
  const todas = p.mensagem ? [...p.historico, { papel: 'aluno' as const, texto: p.mensagem }] : p.historico;
  return todas.slice(-MAX_MENSAGENS_HISTORICO);
}

// ---- Corrigir meu texto ----

export const EsquemaCorrecaoApi = z.object({
  texto_corrigido: z.string(),
  mudancas: z.array(z.object({ antes: z.string(), depois: z.string(), porque_pt: z.string() })),
});

const curto = z.string().transform((s) => s.replace(/\s+/g, ' ').trim()).pipe(z.string().min(1).max(600));

const RespostaCorrecaoValidada = z.object({
  texto_corrigido: z
    .string()
    .transform((s) => s.trim())
    .pipe(z.string().min(1).max(LIMITE_CORRECAO * 2)),
  mudancas: z.array(z.object({ antes: curto, depois: curto, porque_pt: curto })).max(20),
});

export function validarCorrecao(bruto: unknown): RespostaCorrecao | null {
  const r = RespostaCorrecaoValidada.safeParse(bruto);
  return r.success ? r.data : null;
}

/** Normaliza o texto a corrigir: mantém as quebras de linha, apara e limita. */
export function normalizarTextoCorrecao(texto: unknown): string | null {
  if (typeof texto !== 'string') return null;
  const limpo = texto
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (!limpo || limpo.length > LIMITE_CORRECAO) return null;
  return limpo;
}
