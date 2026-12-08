// Dicas de pronúncia para brasileiros, a partir de uma tabela local (sem rede, sem modelo).
// A dica sai da palavra-alvo e, quando ajuda, do que foi ouvido no lugar dela.

interface Regra {
  /** Identifica a regra nos testes. */
  id: string;
  /** Palavra-alvo só com letras, em minúsculas; `ouvido` é o que o reconhecimento entendeu. */
  serve(alvo: string, ouvido: string): boolean;
  dica(alvo: string): string;
}

const VOZEADAS_TH = new Set([
  'the', 'this', 'that', 'these', 'those', 'them', 'then', 'there', 'they', 'their', 'than', 'though', 'although',
  'other', 'another', 'mother', 'father', 'brother', 'weather', 'together', 'whether', 'rather', 'either',
  'neither', 'breathe', 'clothes', 'without', 'within', 'themselves', 'therefore', 'further', 'bother', 'gather',
]);
const H_MUDO = new Set(['hour', 'hours', 'honest', 'honestly', 'honor', 'honour', 'heir', 'herb']);
const EXCECOES_ED = new Set(['hundred', 'sacred', 'naked', 'wicked', 'kindred', 'hatred', 'red', 'bed', 'need', 'speed', 'seed', 'feed', 'weed', 'indeed', 'proceed', 'succeed', 'exceed', 'bleed', 'breed', 'greed', 'agreed', 'freed']);
const VOGAL = /[aeiou]/;

/** Dicas feitas à mão para as palavras mais comuns (têm prioridade sobre as regras gerais). */
const PALAVRAS: Record<string, string> = {
  years: 'comece com um i curto e deslize (yirz). Brasileiro costuma engolir o y e falar "ears".',
  year: 'comece com um i curto e deslize (yir). Brasileiro costuma engolir o y e falar "ear".',
  working: 'o "or" é um som de "ér" com a língua levantada, sem abrir o "o" como em "walking".',
  work: 'o "or" é um som de "ér" com a língua levantada, sem abrir o "o" como em "walk".',
  world: 'o "or" é um "ér" (uérld); termine com o "l" escuro, a língua encostando no céu da boca.',
  word: 'o "or" é um "ér" (uérd), sem abrir o "o".',
  the: 'ponha a ponta da língua entre os dentes e vibre a voz, sem trocar por "d" nem por "z".',
  three: 'ponta da língua entre os dentes, só sopro (sem voz), e depois o "r" com a língua curvada: não é "tri".',
  through: 'th (sopro com a língua entre os dentes) + "ru": uma sílaba só, sem o "gh".',
  though: 'th vozeado + "ou": o "gh" não se fala.',
  thought: 'th (sopro com a língua entre os dentes) + "ót": o "gh" não se fala.',
  enough: 'termina em "f": i-NÃF. O "gh" soa como "f".',
  comfortable: 'três sílabas, não quatro: CÂMF-ter-bul.',
  vegetable: 'três sílabas: VÉDJ-ta-bul.',
  wednesday: 'o primeiro "d" é mudo: UÉNZ-dei.',
  island: 'o "s" é mudo: AI-lend.',
  listen: 'o "t" é mudo: LI-sen.',
  often: 'o "t" costuma ficar mudo: Ó-fen.',
  walk: 'o "l" é mudo: uóc.',
  talk: 'o "l" é mudo: tóc.',
  would: 'o "l" é mudo e o "ou" é curto: uúd.',
  could: 'o "l" é mudo e o "ou" é curto: cúd.',
  should: 'o "l" é mudo e o "sh" é como o "x" de "xá": chúd.',
  know: 'o "k" é mudo: nôu.',
  knew: 'o "k" é mudo: niú.',
  write: 'o "w" é mudo: rait.',
  wrong: 'o "w" é mudo: rông.',
  answer: 'o "w" é mudo: ÉN-ser.',
  two: 'o "w" é mudo: tu.',
  busy: 'o "u" soa como "i": BI-zi.',
  business: 'duas sílabas: BIZ-nes.',
  beautiful: 'comece com "biu": BIÚ-ti-ful.',
  because: 'a segunda sílaba soa como "côz" ou "cóz": bi-CÓZ.',
  people: 'o "o" é mudo: PI-pol.',
  clothes: 'uma sílaba: clôuz.',
  rural: 'o "r" inicial é curvado, sem o "rr" de "rato".',
  really: 'comece com um "r" curvado (ríli); o "ea" soa como "i".',
  here: 'o "h" é um sopro suave de ar, não pode sumir: HIR, não "ir".',
  have: 'o "h" é um sopro suave de ar e o "a" é aberto: HÉV, não "ave".',
  how: 'o "h" é um sopro suave de ar: HAU, não "au".',
  hello: 'o "h" é um sopro suave de ar: he-LÔU, não "elô".',
};

const REGRAS: Regra[] = [
  {
    id: 'h-mudo',
    serve: (a) => H_MUDO.has(a),
    dica: () => 'o "h" é mudo nesta palavra: comece direto pela vogal.',
  },
  {
    id: 'th-vozeado',
    serve: (a) => VOZEADAS_TH.has(a),
    dica: () => 'th com voz: ponha a ponta da língua entre os dentes e vibre. Brasileiro costuma trocar por "d" ou "z".',
  },
  {
    id: 'th',
    serve: (a) => a.includes('th'),
    dica: () => 'th sem voz: ponta da língua entre os dentes e só sopro. Brasileiro costuma trocar por "t", "s" ou "f".',
  },
  {
    id: 's-inicial',
    serve: (a) => /^s(t|p|k|c|m|n|l|w)/.test(a) && !/^sc[ei]/.test(a),
    dica: (a) => `comece só com o "s", sem "i" antes: "${a}" não é "e${a}".`,
  },
  {
    id: 'ed',
    serve: (a) => a.length >= 4 && /[^aeiou]ed$/.test(a) && !EXCECOES_ED.has(a),
    dica: (a) => {
      const antes = a.slice(-3, -2);
      if (antes === 't' || antes === 'd') return 'depois de "t" ou "d" o "-ed" vira uma sílaba: "id" (wanted = UÓN-tid).';
      if ('pkfsxhc'.includes(antes)) return 'depois deste som o "-ed" é só um "t" no final, sem a vogal: "worked" = uérkt.';
      return 'o "-ed" aqui é só um "d" no final, sem a vogal "e": "played" = pleid.';
    },
  },
  {
    id: 'h-inicial',
    serve: (a) => a.startsWith('h'),
    dica: () => 'o "h" inicial é um sopro suave de ar (como o "r" de "rato" em alguns sotaques) e não pode sumir.',
  },
  {
    id: 'r-inicial',
    serve: (a) => a.startsWith('r'),
    dica: () => 'o "r" inicial é feito com a língua curvada para trás, sem tocar o céu da boca. Não é o "rr" de "rato".',
  },
  {
    id: 'y-inicial',
    serve: (a) => a.startsWith('y'),
    dica: () => 'o "y" inicial é um "i" rápido que desliza para a vogal. Brasileiro costuma engolir esse som.',
  },
  {
    id: 'ing',
    serve: (a) => a.length > 4 && a.endsWith('ing'),
    dica: () => 'termine com o "ng" nasal, sem o "gui" no final: "working" não é "workingui".',
  },
  {
    id: 'tion',
    serve: (a) => /(tion|sion|cian)s?$/.test(a),
    dica: () => 'o final "-tion" soa como "chen" (como o "x" de "xá" + "en"): action = ÉK-chen, não "ékiçon".',
  },
  {
    id: 'ch',
    serve: (a) => /ch/.test(a),
    dica: () => 'o "ch" é um "tch" (como em "tchau"), com um estalo da língua no começo.',
  },
  {
    id: 'sh',
    serve: (a) => /sh/.test(a),
    dica: () => 'o "sh" é como o "x" de "xá", sem o "t" na frente e sem virar "s".',
  },
  {
    id: 'i-longo',
    serve: (a) => /ee|ea/.test(a) && !/ear|ealth|ead|eath|eak?fast|eady/.test(a),
    dica: () => 'o "ee/ea" é um "i" longo, com a boca esticada num sorriso: "seat", não "sit".',
  },
  {
    id: 'i-curto',
    serve: (a) => /^[^aeiou]+i[^aeiouy]+$/.test(a),
    dica: () => 'o "i" é curto e relaxado, entre "i" e "e": "ship" não é "sheep".',
  },
  {
    id: 'v',
    serve: (a, o) => a.includes('v') && o !== '' && !o.includes('v'),
    dica: () => 'no "v" os dentes de cima tocam o lábio de baixo e a voz vibra. Não é "b" nem "w".',
  },
  {
    id: 'w-inicial',
    serve: (a) => a.startsWith('w'),
    dica: () => 'o "w" inicial é um "u" rápido com os lábios bem arredondados, soltando para a vogal.',
  },
  {
    id: 'consoante-final',
    serve: (a) => /[dgbkpt]$/.test(a) && a.length > 2,
    dica: () => 'termine na consoante, sem acrescentar "i" ou "e" no fim: "bad" não é "bédi".',
  },
];

/**
 * O que foi ouvido é a própria palavra sem o final ("year" no lugar de "years"): o problema é o final
 * que sumiu, não o começo da palavra. Aí as dicas do começo (como a do "y") estariam erradas.
 */
function dicaDoFinalQueSumiu(alvo: string, ouvido: string): string | null {
  if (ouvido.length < 3 || ouvido.length >= alvo.length || !alvo.startsWith(ouvido)) return null;
  const final = alvo.slice(ouvido.length);
  if (final === 's' || final === 'es') {
    return `o "s" do final ficou de fora: termine "${alvo}" com o som de "s" ou "z" no fim, sem cortar a palavra.`;
  }
  if (final === 'ed') return `o "-ed" do final ficou de fora: termine "${alvo}" com o "d" ou "t" no fim, sem cortar a palavra.`;
  return null;
}

/**
 * Dica curta, em português, para uma palavra que saiu diferente. Devolve null quando a tabela não
 * tem nada útil a dizer (melhor calar do que inventar).
 */
export function dicaDaPalavra(palavra: string, ouvido?: string): string | null {
  const alvo = palavra.toLowerCase().replace(/[^a-z']/g, '').replace(/^'+|'+$/g, '');
  if (!alvo || !VOGAL.test(alvo)) return null;
  const ouvidoLimpo = (ouvido ?? '').toLowerCase().replace(/[^a-z']/g, '');
  const final = dicaDoFinalQueSumiu(alvo, ouvidoLimpo);
  if (final) return final;
  const feita = PALAVRAS[alvo];
  if (feita) return feita;
  for (const regra of REGRAS) if (regra.serve(alvo, ouvidoLimpo)) return regra.dica(alvo);
  return null;
}

/** Nome da regra que serviu (para os testes). */
export function regraDaPalavra(palavra: string, ouvido = ''): string | null {
  const alvo = palavra.toLowerCase().replace(/[^a-z']/g, '');
  if (dicaDoFinalQueSumiu(alvo, ouvido.toLowerCase().replace(/[^a-z']/g, ''))) return 'final-que-sumiu';
  if (PALAVRAS[alvo]) return `palavra:${alvo}`;
  return REGRAS.find((r) => r.serve(alvo, ouvido.toLowerCase()))?.id ?? null;
}

export interface DicaDaFala {
  palavra: string;
  texto: string;
}

const semAcento = (t: string): string => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** Sons que as dicas costumam citar sem aspas ("th com voz", "o ng final"). */
const SONS_SOLTOS = /\b(th|ng|sh|ch|ed|tion)\b/g;

/**
 * Os "assuntos" de uma dica: o que ela cita entre aspas ("h", "or", "-ed") e os sons soltos (th, ng...).
 * Serve para saber se duas dicas falam da mesma coisa, sem depender de o texto ser igual.
 */
function assuntosDaDica(texto: string): Set<string> {
  const t = semAcento(texto);
  const saida = new Set<string>();
  for (const m of t.matchAll(/"([^"]{1,10})"/g)) {
    const frag = (m[1] ?? '').replace(/[^a-z]/g, '');
    if (frag) saida.add(frag);
  }
  for (const m of t.matchAll(SONS_SOLTOS)) if (m[1]) saida.add(m[1]);
  return saida;
}

/**
 * A dica do tutor (já na tela, na linha do trecho) já cobre esta palavra? Sim quando ela cita a própria
 * palavra ou o mesmo som entre aspas. Aí a tabela local cala: o mesmo conselho não aparece duas vezes.
 */
export function dicaJaCoberta(palavra: string, dicaLocal: string, dicaTutor: string): boolean {
  if (!dicaTutor.trim()) return false;
  const alvo = semAcento(palavra).replace(/[^a-z']/g, '');
  const tutor = semAcento(dicaTutor);
  if (alvo.length >= 2 && new RegExp(`(^|[^a-z'])${alvo}($|[^a-z'])`).test(tutor)) return true;
  const doTutor = assuntosDaDica(dicaTutor);
  for (const a of assuntosDaDica(dicaLocal)) if (doTutor.has(a)) return true;
  return false;
}

/**
 * Até `max` dicas para as palavras erradas (uma por palavra, sem repetir a mesma dica).
 * `dicaDoTutor` é o texto que o tutor já mostrou para esta frase: dicas sobre o mesmo assunto ficam de fora.
 */
export function dicasDaFala(
  erradas: ReadonlyArray<{ texto: string; ouvido?: string | undefined }>,
  max = 3,
  dicaDoTutor = '',
): DicaDaFala[] {
  const vistas = new Set<string>();
  const saida: DicaDaFala[] = [];
  for (const e of erradas) {
    const texto = dicaDaPalavra(e.texto, e.ouvido);
    if (!texto || vistas.has(texto)) continue;
    if (dicaJaCoberta(e.texto, texto, dicaDoTutor)) continue;
    vistas.add(texto);
    saida.push({ palavra: e.texto.replace(/^[^\p{L}']+|[^\p{L}']+$/gu, ''), texto });
    if (saida.length >= max) break;
  }
  return saida;
}
