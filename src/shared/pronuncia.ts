// Comparação entre a frase que o aluno devia falar e o que o reconhecimento ouviu.
// Tudo puro (sem DOM, sem Node), para valer no renderer e nos testes.

export type EstadoPalavra = 'certa' | 'diferente' | 'faltou';

export interface PalavraComparada {
  /** Como a palavra aparece na frase-alvo (com a pontuação, para mostrar na tela). */
  texto: string;
  estado: EstadoPalavra;
  /** O que foi ouvido no lugar (só quando o estado é "diferente"). */
  ouvido?: string | undefined;
}

export interface Comparacao {
  palavras: PalavraComparada[];
  certas: number;
  total: number;
  /** Palavras ouvidas que não existem na frase-alvo. */
  extras: string[];
  /** true quando nada foi ouvido (silêncio, ruído). */
  vazio: boolean;
}

// ---------------------------------------------------------------------------------------------
// Normalização

const UNIDADES = [
  'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve',
  'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen',
];
const DEZENAS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const ORDINAIS_IRREGULARES: Record<string, string> = {
  one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth',
};

function menorQueMil(n: number): string[] {
  const saida: string[] = [];
  if (n >= 100) {
    saida.push(UNIDADES[Math.floor(n / 100)] as string, 'hundred');
    n %= 100;
  }
  if (n >= 20) {
    saida.push(DEZENAS[Math.floor(n / 10)] as string);
    n %= 10;
    if (n > 0) saida.push(UNIDADES[n] as string);
  } else if (n > 0 || saida.length === 0) {
    saida.push(UNIDADES[n] as string);
  }
  return saida;
}

/** Número inteiro em palavras, em inglês ("42" vira ["forty", "two"]). Acima de 999 bilhões devolve os dígitos. */
export function numeroPorExtenso(n: number): string[] {
  if (!Number.isSafeInteger(n) || n < 0 || n >= 1e12) return [String(n)];
  if (n === 0) return ['zero'];
  const escalas: Array<[number, string]> = [
    [1e9, 'billion'],
    [1e6, 'million'],
    [1e3, 'thousand'],
  ];
  const saida: string[] = [];
  let resto = n;
  for (const [valor, nome] of escalas) {
    if (resto >= valor) {
      saida.push(...menorQueMil(Math.floor(resto / valor)), nome);
      resto %= valor;
    }
  }
  if (resto > 0) saida.push(...menorQueMil(resto));
  return saida;
}

function ordinalPorExtenso(n: number): string[] {
  const palavras = numeroPorExtenso(n);
  const ultima = palavras[palavras.length - 1] as string;
  const irregular = ORDINAIS_IRREGULARES[ultima];
  let ord: string;
  if (irregular) ord = irregular;
  else if (ultima.endsWith('y')) ord = `${ultima.slice(0, -1)}ieth`;
  else ord = `${ultima}th`;
  return [...palavras.slice(0, -1), ord];
}

const CONTRACOES: Record<string, string[]> = {
  "can't": ['can', 'not'],
  cannot: ['can', 'not'],
  "won't": ['will', 'not'],
  "shan't": ['shall', 'not'],
  "ain't": ['is', 'not'],
  "let's": ['let', 'us'],
  gonna: ['going', 'to'],
  wanna: ['want', 'to'],
  gotta: ['got', 'to'],
  gimme: ['give', 'me'],
  lemme: ['let', 'me'],
  kinda: ['kind', 'of'],
  "y'all": ['you', 'all'],
  "ma'am": ['madam'],
  "o'clock": ['o', 'clock'],
};
const COM_APOSTROFO_S = new Set(['he', 'she', 'it', 'that', 'there', 'here', 'what', 'who', 'where', 'how', 'when', 'why']);
const INTERJEICOES = new Set(['um', 'uh', 'uhh', 'umm', 'hmm', 'hm', 'mm', 'mmm', 'ah', 'er', 'erm']);

/** Expande uma única palavra (já em minúsculas, sem pontuação nas pontas) em suas palavras-base. */
function expandirPalavra(p: string): string[] {
  if (!p) return [];
  const fixo = CONTRACOES[p];
  if (fixo) return fixo;
  if (/^\d+(st|nd|rd|th)$/.test(p)) return ordinalPorExtenso(Number.parseInt(p, 10));
  if (/^\d+$/.test(p)) return numeroPorExtenso(Number.parseInt(p, 10));
  if (/^\d+\.\d+$/.test(p)) {
    const [inteira = '0', decimal = ''] = p.split('.');
    return [...numeroPorExtenso(Number.parseInt(inteira, 10)), 'point', ...[...decimal].map((d) => UNIDADES[Number(d)] as string)];
  }
  const m = /^(.+?)'(s|re|ve|ll|m|d|t)$/.exec(p);
  if (m) {
    const base = m[1] as string;
    switch (m[2]) {
      case 're':
        return [...expandirPalavra(base), 'are'];
      case 've':
        return [...expandirPalavra(base), 'have'];
      case 'll':
        return [...expandirPalavra(base), 'will'];
      case 'm':
        return [...expandirPalavra(base), 'am'];
      case 'd':
        return [...expandirPalavra(base), 'would'];
      case 's':
        // "it's" é "it is"; "John's" é posse e fica como está.
        return COM_APOSTROFO_S.has(base) ? [base, 'is'] : [p];
      case 't': {
        // "don't" -> "do not"; "isn't" -> "is not".
        const raiz = base.endsWith('n') ? base.slice(0, -1) : base;
        return [raiz, 'not'];
      }
    }
  }
  return [p.replace(/'/g, '')].filter(Boolean);
}

/** Tira o que não é palavra e quebra "twenty-four", "5%", "$10" em palavras-base. */
function palavrasDoToken(token: string): string[] {
  let t = token.toLowerCase().replace(/[‘’ʼ`´]/g, "'").replace(/…/g, ' ');
  // Símbolos que se falam.
  t = t.replace(/&/g, ' and ');
  const moeda = /^\$(\d[\d,.]*)/.exec(t);
  const percentual = /^(\d[\d,.]*)%/.exec(t);
  const sufixos: string[] = [];
  if (moeda) {
    t = moeda[1] as string;
    sufixos.push('dollars');
  } else if (percentual) {
    t = percentual[1] as string;
    sufixos.push('percent');
  }
  t = t.replace(/(\d),(?=\d{3}\b)/g, '$1'); // 1,000 -> 1000
  const saida: string[] = [];
  for (const pedaco of t.split(/[\s\-‐-―/]+/)) {
    // Mantém letras, dígitos, apóstrofo e ponto decimal entre dígitos.
    const limpo = pedaco
      .replace(/(\d)\.(?=\d)/g, '$1\u0000')
      .replace(/[^\p{L}\p{N}'\u0000]/gu, '')
      .replace(/\u0000/g, '.')
      .replace(/^'+|'+$/g, '');
    saida.push(...expandirPalavra(limpo));
  }
  return [...saida, ...sufixos];
}

/** Palavras-base de um texto: minúsculas, sem pontuação, números por extenso e contrações abertas. */
export function normalizarPalavras(texto: string): string[] {
  return texto
    .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ') // "[BLANK_AUDIO]", "(silence)": marcas do reconhecedor
    .split(/\s+/)
    .flatMap(palavrasDoToken)
    .filter((p) => !INTERJEICOES.has(p));
}

// ---------------------------------------------------------------------------------------------
// Alinhamento

type Operacao = 'igual' | 'troca' | 'falta' | 'sobra';

interface Passo {
  op: Operacao;
  alvo?: number;
  ouvido?: number;
}

/** Distância de edição entre duas listas de palavras, devolvendo o caminho (prefere trocar a apagar+inserir). */
function alinhar(alvo: string[], ouvido: string[]): Passo[] {
  const n = alvo.length;
  const m = ouvido.length;
  const custo: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = 0; i <= n; i++) (custo[i] as number[])[0] = i;
  for (let j = 0; j <= m; j++) (custo[0] as number[])[j] = j;
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const igual = alvo[i - 1] === ouvido[j - 1];
      const diag = (custo[i - 1] as number[])[j - 1] as number;
      const cima = (custo[i - 1] as number[])[j] as number;
      const esq = (custo[i] as number[])[j - 1] as number;
      (custo[i] as number[])[j] = Math.min(diag + (igual ? 0 : 1), cima + 1, esq + 1);
    }
  }
  const passos: Passo[] = [];
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    const atual = (custo[i] as number[])[j] as number;
    if (i > 0 && j > 0) {
      const igual = alvo[i - 1] === ouvido[j - 1];
      if (atual === ((custo[i - 1] as number[])[j - 1] as number) + (igual ? 0 : 1)) {
        passos.push({ op: igual ? 'igual' : 'troca', alvo: i - 1, ouvido: j - 1 });
        i--;
        j--;
        continue;
      }
    }
    if (i > 0 && atual === ((custo[i - 1] as number[])[j] as number) + 1) {
      passos.push({ op: 'falta', alvo: i - 1 });
      i--;
    } else {
      passos.push({ op: 'sobra', ouvido: j - 1 });
      j--;
    }
  }
  return passos.reverse();
}

/**
 * Compara a frase-alvo com o texto reconhecido, palavra por palavra. "I've" vale "I have" e "2" vale
 * "two": os dois lados passam pela mesma normalização. Cada palavra da frase-alvo (como escrita,
 * com pontuação) fica "certa", "diferente" (com o que foi ouvido no lugar) ou "faltou".
 */
export function compararFala(alvo: string, ouvido: string): Comparacao {
  // Cada palavra visível da frase-alvo vira uma ou mais palavras-base; guardamos de onde veio cada uma.
  const visiveis: Array<{ texto: string; base: string[] }> = [];
  for (const token of alvo.split(/\s+/).filter(Boolean)) {
    const base = palavrasDoToken(token);
    if (base.length) visiveis.push({ texto: token, base });
  }
  const baseAlvo: string[] = [];
  const dono: number[] = [];
  visiveis.forEach((v, idx) => {
    for (const b of v.base) {
      baseAlvo.push(b);
      dono.push(idx);
    }
  });
  const baseOuvido = normalizarPalavras(ouvido);

  const passos = alinhar(baseAlvo, baseOuvido);
  const certas = new Array<boolean>(visiveis.length).fill(true);
  const ouvidas: string[][] = visiveis.map(() => []);
  const extras: string[] = [];
  // Palavras ouvidas "sobrando" logo depois de uma troca ainda pertencem à mesma palavra visível
  // (ex.: o aluno disse "year s"); as que sobram sem dono vão para "extras".
  let ultimoDono = -1;
  for (const p of passos) {
    if (p.op === 'sobra') {
      const palavra = baseOuvido[p.ouvido as number] as string;
      if (ultimoDono >= 0 && !certas[ultimoDono]) (ouvidas[ultimoDono] as string[]).push(palavra);
      else extras.push(palavra);
      continue;
    }
    const d = dono[p.alvo as number] as number;
    ultimoDono = d;
    if (p.op === 'igual') continue;
    certas[d] = false;
    if (p.op === 'troca') (ouvidas[d] as string[]).push(baseOuvido[p.ouvido as number] as string);
  }

  const palavras: PalavraComparada[] = visiveis.map((v, idx) => {
    if (certas[idx]) return { texto: v.texto, estado: 'certa' };
    const ouvidoAqui = (ouvidas[idx] as string[]).join(' ');
    if (!ouvidoAqui) return { texto: v.texto, estado: 'faltou' };
    return { texto: v.texto, estado: 'diferente', ouvido: ouvidoAqui };
  });
  return {
    palavras,
    certas: palavras.filter((p) => p.estado === 'certa').length,
    total: palavras.length,
    extras,
    vazio: baseOuvido.length === 0,
  };
}

/** Só as letras da palavra, em minúsculas ("years." vira "years"). */
export function soLetras(texto: string): string {
  return texto.toLowerCase().replace(/[^a-z']/g, '').replace(/^'+|'+$/g, '');
}

/** "7 de 8", para a nota. */
export function notaDe(c: Pick<Comparacao, 'certas' | 'total'>): string {
  return `${c.certas} de ${c.total}`;
}
