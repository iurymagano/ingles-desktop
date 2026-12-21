import type {
  MensagemConversa,
  RespostaConversa,
  RespostaCorrecao,
  RespostaTutor,
  ResultadoConversa,
  ResultadoCorrecao,
  ResultadoTutor,
  Tema,
  Trecho,
} from '../../shared/tipos';
import Anthropic from '@anthropic-ai/sdk';
import { ERRO_ENTRADA, ERRO_ENTRADA_CORRECAO, ERRO_SEM_CHAVE, mapearErro } from './erros';
import { normalizarEntrada } from './esquema';
import { mensagensParaApi, normalizarPedidoConversa, normalizarTextoCorrecao } from './esquema-conversa';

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

// Sílaba forte e dicas fixas dos trechos conhecidos; os outros ganham a última palavra em maiúsculas.
const PRONUNCIA: Record<string, { silaba_forte: string; dica_br?: string }> = {
  if: { silaba_forte: 'IF' },
  someone: { silaba_forte: 'SOME-one' },
  'i am great!': { silaba_forte: 'I am GREAT!' },
  'how do you respond?': {
    silaba_forte: 'how do you re-SPOND?',
    dica_br: 'O "d" final de "respond" é leve; não acrescente um "i" no fim.',
  },
  nice: { silaba_forte: 'NICE' },
  'to meet you': { silaba_forte: 'to MEET you', dica_br: 'O "ee" de "meet" é longo, diferente do "i" curto de "mit".' },
  'could i have': { silaba_forte: 'COULD I HAVE', dica_br: 'O "l" de "could" é mudo.' },
  'the check': { silaba_forte: 'the CHECK', dica_br: 'No "th" de "the", a ponta da língua encosta nos dentes de cima.' },
  please: { silaba_forte: 'PLEASE' },
  "i'm looking forward to": {
    silaba_forte: "I'm LOOK-ing FOR-ward to",
    dica_br: 'O "r" de "forward" é suave, quase sem vibrar.',
  },
  "i'm tired.": { silaba_forte: "I'm TIRED" },
  "i'm": { silaba_forte: "I'm" },
  tired: { silaba_forte: 'TIRED', dica_br: 'O "-ed" de "tired" soa como um "d" só, sem sílaba extra.' },
  "i'm exhausted": {
    silaba_forte: "I'm ex-HAUST-ed",
    dica_br: 'O "h" de "exhausted" é mudo: soa "ig-ZÓS-tid".',
  },
};

function comPronuncia(t: Trecho): Trecho {
  const fixa = PRONUNCIA[t.en.toLowerCase().replace(/\s+/g, ' ').trim()];
  if (fixa) return { ...t, ...fixa };
  const palavras = t.en.split(' ');
  const ultima = palavras.pop() ?? '';
  return { ...t, silaba_forte: [...palavras, ultima.toUpperCase()].join(' ') };
}

function comTrechosPronunciados(r: RespostaTutor): RespostaTutor {
  return { ...r, trechos: r.trechos.map(comPronuncia) };
}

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
 *   "!erro-chave" tutor indisponível (sem "tentar de novo")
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
  return { ok: true, resposta: comTrechosPronunciados(FIXAS[chave(texto)] ?? respostaGenerica(texto)) };
}

// ---- Conversa e correção (tutor falso) ----

const ABERTURAS: Record<Tema, RespostaConversa> = {
  livre: { parceiro_en: 'Hi! How was your day so far?', parceiro_pt: 'Oi! Como foi o seu dia até agora?' },
  restaurante: {
    parceiro_en: 'Welcome! Are you ready to order, or do you need a few more minutes?',
    parceiro_pt: 'Bem-vindo! Você já quer pedir ou precisa de mais alguns minutos?',
  },
  trabalho: { parceiro_en: 'So, how long have you been working here?', parceiro_pt: 'Então, há quanto tempo você trabalha aqui?' },
  viagem: { parceiro_en: 'Welcome to the airport! Where are you flying today?', parceiro_pt: 'Bem-vindo ao aeroporto! Para onde você vai voar hoje?' },
};

const SEGUIMENTOS: Record<Tema, Array<[string, string]>> = {
  livre: [
    ['Nice! What are you doing this weekend?', 'Legal! O que você vai fazer neste fim de semana?'],
    ['That sounds fun. Do you do that often?', 'Parece divertido. Você faz isso com frequência?'],
  ],
  restaurante: [
    ['Great choice. Would you like something to drink?', 'Ótima escolha. Você gostaria de algo para beber?'],
    ['Sure. Anything else for you today?', 'Claro. Mais alguma coisa para você hoje?'],
  ],
  trabalho: [
    ['I see. And what do you like most about your job?', 'Entendi. E do que você mais gosta no seu trabalho?'],
    ['Interesting. Do you work with a team?', 'Interessante. Você trabalha em equipe?'],
  ],
  viagem: [
    ['Nice! Do you have any bags to check in?', 'Legal! Você tem malas para despachar?'],
    ['Got it. Would you like a window or an aisle seat?', 'Entendi. Você prefere janela ou corredor?'],
  ],
};

const CASOS_CONVERSA: Record<string, RespostaConversa> = {
  'i am working here since two years': {
    parceiro_en: 'Two years, nice! What do you do here?',
    parceiro_pt: 'Dois anos, legal! O que você faz aqui?',
    correcao: {
      frase_en: "I've been working here for two years.",
      porque_pt:
        'Para algo que começou no passado e continua, use **have been working** e **for** + tempo, no lugar de **am working** e **since**.',
    },
  },
  'i go to the restaurant yesterday': {
    parceiro_en: 'Oh nice! What did you eat there?',
    parceiro_pt: 'Que legal! O que você comeu lá?',
    correcao: {
      frase_en: 'I went to the restaurant yesterday.',
      porque_pt: 'Com "yesterday" a ação já terminou, então use o passado: **went**, não **go**.',
    },
  },
  'como eu digo que estou cansado': {
    parceiro_en: 'No worries, take your time. Are you tired after work today?',
    parceiro_pt: 'Sem problemas, com calma. Você está cansado depois do trabalho hoje?',
    ajuda: {
      frase_en: "I'm tired.",
      traducao_pt: 'Estou cansado.',
      trechos: [
        { en: "I'm", pt: 'Eu estou' },
        { en: 'tired', pt: 'cansado' },
        { en: "I'm exhausted", pt: 'Estou exausto' },
      ],
    },
  },
};

function chaveConversa(texto: string): string {
  return texto.toLowerCase().replace(/\s+/g, ' ').replace(/[.!?]+$/g, '').trim();
}

function fala(r: RespostaConversa): RespostaConversa {
  const ajuda = r.ajuda ? { ...r.ajuda, trechos: r.ajuda.trechos.map(comPronuncia) } : undefined;
  return { ...r, ...(ajuda ? { ajuda } : {}) };
}

function respostaDeConversa(tema: Tema, mensagens: MensagemConversa[], mensagem: string): RespostaConversa {
  if (!mensagem) return ABERTURAS[tema];
  const caso = CASOS_CONVERSA[chaveConversa(mensagem)];
  if (caso) return fala(caso);
  const vez = mensagens.filter((m) => m.papel === 'aluno').length;
  const [en, pt] = SEGUIMENTOS[tema][vez % SEGUIMENTOS[tema].length] ?? SEGUIMENTOS[tema][0] ?? ['Tell me more.', 'Me conte mais.'];
  if (PALAVRAS_PT.test(mensagem)) {
    return fala({
      parceiro_en: en,
      parceiro_pt: pt,
      ajuda: {
        frase_en: 'I would like to know more about that.',
        traducao_pt: 'Eu gostaria de saber mais sobre isso.',
        trechos: [
          { en: 'I would like to', pt: 'Eu gostaria de' },
          { en: 'know more', pt: 'saber mais' },
        ],
      },
    });
  }
  return { parceiro_en: en, parceiro_pt: pt };
}

/**
 * Conversa de teste. Gatilhos: "!erro-rede", "!erro-chave" e "!demora ..." (como no chat).
 * Casos fixos: "I am working here since two years." (corrige), "I go to the restaurant yesterday."
 * (corrige), "Como eu digo que estou cansado?" (ajuda). Outro texto em português gera ajuda
 * genérica e em inglês só a resposta do parceiro.
 */
export async function conversarFalso(pedidoBruto: unknown): Promise<ResultadoConversa> {
  const pedido = normalizarPedidoConversa(pedidoBruto);
  if (!pedido) return { ok: false, erro: ERRO_ENTRADA };
  if (pedido.mensagem.startsWith('!erro-rede')) {
    return { ok: false, erro: mapearErro(new Anthropic.APIConnectionError({})) };
  }
  if (pedido.mensagem.startsWith('!erro-chave')) return { ok: false, erro: ERRO_SEM_CHAVE };
  let mensagem = pedido.mensagem;
  if (mensagem.startsWith('!demora')) {
    await espera(1500);
    mensagem = mensagem.replace(/^!demora\s*/, '') || 'Nice to meet you';
  }
  return { ok: true, resposta: respostaDeConversa(pedido.tema, mensagensParaApi({ ...pedido, mensagem }), mensagem) };
}

const CORRECOES: Record<string, RespostaCorrecao> = {
  'i am working here since two years': {
    texto_corrigido: "I've been working here for two years.",
    mudancas: [
      { antes: 'am working', depois: "'ve been working", porque_pt: 'Algo que começou no passado e continua pede o present perfect.' },
      { antes: 'since two years', depois: 'for two years', porque_pt: 'Com um período de tempo, use "for"; "since" é para um ponto no tempo.' },
    ],
  },
  'i go to school yesterday': {
    texto_corrigido: 'I went to school yesterday.',
    mudancas: [{ antes: 'go', depois: 'went', porque_pt: 'Com "yesterday" a ação já terminou, então use o passado: went.' }],
  },
};

/** Correção de teste. Gatilhos: "!erro-rede" e "!erro-chave". Texto sem erro volta igual, sem mudanças. */
export async function corrigirFalso(textoBruto: string): Promise<ResultadoCorrecao> {
  const texto = normalizarTextoCorrecao(textoBruto);
  if (!texto) return { ok: false, erro: ERRO_ENTRADA_CORRECAO };
  if (texto.startsWith('!erro-rede')) return { ok: false, erro: mapearErro(new Anthropic.APIConnectionError({})) };
  if (texto.startsWith('!erro-chave')) return { ok: false, erro: ERRO_SEM_CHAVE };
  const caso = CORRECOES[chaveConversa(texto)];
  if (caso) return { ok: true, resposta: caso };
  if (PALAVRAS_PT.test(texto)) {
    return {
      ok: true,
      resposta: {
        texto_corrigido: 'I would like to know more about that.',
        mudancas: [{ antes: texto, depois: 'I would like to know more about that.', porque_pt: 'Tradução para um inglês natural.' }],
      },
    };
  }
  return { ok: true, resposta: { texto_corrigido: texto, mudancas: [] } };
}
