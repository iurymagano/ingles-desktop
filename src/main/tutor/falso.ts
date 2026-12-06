import type { RespostaTutor, ResultadoTutor } from '../../shared/tipos';
import Anthropic from '@anthropic-ai/sdk';
import { ERRO_ENTRADA, ERRO_SEM_CHAVE, mapearErro } from './erros';
import { normalizarEntrada } from './esquema';

// Tutor falso para testes e desenvolvimento sem rede (INGLES_TUTOR=falso).
// Respostas fixas e determinísticas. Nenhuma chamada ao Claude acontece aqui.

const FIXAS: Record<string, RespostaTutor> = {
  "if someone says 'i am great!', how do you respond?": {
    entrada_idioma: 'en',
    frase_en: "If someone says 'I am great!', how do you respond?",
    traducao_pt: 'Se alguém diz "Estou ótimo!", como você responde?',
    trechos: [
      { en: 'If', pt: 'Se' },
      { en: 'Someone', pt: 'Alguém' },
      { en: 'I am great!', pt: 'Estou ótimo!' },
      { en: 'How do you respond?', pt: 'Como você responde?' },
    ],
    exemplos: [
      { en: 'Glad to hear it! What happened?', pt: 'Que bom ouvir isso! O que aconteceu?' },
      { en: "That's awesome. Tell me more.", pt: 'Que demais. Me conta mais.' },
    ],
  },
  'nice to meet you': {
    entrada_idioma: 'en',
    frase_en: 'Nice to meet you.',
    traducao_pt: 'Prazer em conhecer você.',
    trechos: [
      { en: 'Nice', pt: 'Legal, agradável' },
      { en: 'to meet you', pt: 'em conhecer você', nota: 'Soa como "tu mítchu".' },
    ],
    exemplos: [
      { en: "It's really nice to meet you, Ana.", pt: 'É muito bom conhecer você, Ana.' },
      { en: 'Nice to meet you too!', pt: 'Prazer em conhecer você também!' },
    ],
  },
  'como eu peço a conta no restaurante?': {
    entrada_idioma: 'pt',
    frase_en: 'Could I have the check, please?',
    traducao_pt: 'Posso pedir a conta, por favor?',
    trechos: [
      { en: 'Could I have', pt: 'Posso pedir' },
      { en: 'the check', pt: 'a conta' },
      { en: 'please', pt: 'por favor' },
    ],
    exemplos: [
      { en: 'Can we get the check, please?', pt: 'Pode trazer a conta, por favor?' },
      { en: 'Could we split the bill?', pt: 'Podemos dividir a conta?' },
    ],
  },
  "i'm looking forward to it": {
    entrada_idioma: 'en',
    frase_en: "I'm looking forward to it.",
    traducao_pt: 'Estou ansioso por isso.',
    trechos: [
      { en: "I'm looking forward to", pt: 'Estou ansioso por' },
      { en: 'it', pt: 'isso' },
    ],
    exemplos: [
      { en: "I'm really looking forward to the trip.", pt: 'Estou muito ansioso pela viagem.' },
      { en: 'We are looking forward to seeing you.', pt: 'Estamos ansiosos para ver você.' },
    ],
  },
};

function chave(entrada: string): string {
  return entrada.toLowerCase().replace(/[\s]+/g, ' ').replace(/[.!]+$/g, '').trim();
}

const PALAVRAS_PT = /\b(como|eu|você|voce|que|não|nao|para|com|uma|um|por|favor|onde|quando|obrigado|oi|olá|ola)\b|[ãõçáéíóúâêô]/i;

function respostaGenerica(entrada: string): RespostaTutor {
  const pt = PALAVRAS_PT.test(entrada);
  if (pt) {
    return {
      entrada_idioma: 'pt',
      frase_en: 'I would like to know more about that.',
      traducao_pt: 'Eu gostaria de saber mais sobre isso.',
      trechos: [
        { en: 'I would like to', pt: 'Eu gostaria de' },
        { en: 'know more', pt: 'saber mais' },
        { en: 'about that', pt: 'sobre isso' },
      ],
      exemplos: [
        { en: 'I would like to learn more about it.', pt: 'Eu gostaria de aprender mais sobre isso.' },
        { en: 'Tell me more about that.', pt: 'Me conte mais sobre isso.' },
      ],
    };
  }
  const frase = /[.!?]$/.test(entrada) ? entrada : `${entrada}.`;
  return {
    entrada_idioma: 'en',
    frase_en: frase,
    traducao_pt: 'Tradução de teste (tutor falso).',
    trechos: [{ en: entrada.replace(/[.!?]+$/, ''), pt: 'trecho de teste' }],
    exemplos: [{ en: 'This is a sample sentence.', pt: 'Esta é uma frase de exemplo.' }],
  };
}

const espera = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Gatilhos de teste, para o e2e e para ver os estados da tela:
 *   "!erro-rede"  falha de rede (com "tentar de novo")
 *   "!erro-chave" falta de chave (leva às Preferências)
 *   "!demora ..." responde depois de 1,5 s (para ver o carregando)
 */
export async function perguntarFalso(entradaBruta: string): Promise<ResultadoTutor> {
  const entrada = normalizarEntrada(entradaBruta);
  if (!entrada) return { ok: false, erro: ERRO_ENTRADA };

  if (entrada.startsWith('!erro-rede')) {
    return { ok: false, erro: mapearErro(new Anthropic.APIConnectionError({})) };
  }
  if (entrada.startsWith('!erro-chave')) return { ok: false, erro: ERRO_SEM_CHAVE };

  let texto = entrada;
  if (entrada.startsWith('!demora')) {
    await espera(1500);
    texto = entrada.replace(/^!demora\s*/, '') || 'Nice to meet you';
  }
  return { ok: true, resposta: FIXAS[chave(texto)] ?? respostaGenerica(texto) };
}
