import { describe, expect, it } from 'vitest';
import { compararFala, normalizarPalavras, notaDe, numeroPorExtenso } from '../../src/shared/pronuncia';

describe('numeroPorExtenso', () => {
  it.each([
    [0, 'zero'],
    [7, 'seven'],
    [13, 'thirteen'],
    [20, 'twenty'],
    [42, 'forty two'],
    [100, 'one hundred'],
    [215, 'two hundred fifteen'],
    [1000, 'one thousand'],
    [2024, 'two thousand twenty four'],
    [1500000, 'one million five hundred thousand'],
  ])('%i vira "%s"', (n, texto) => {
    expect(numeroPorExtenso(n).join(' ')).toBe(texto);
  });
});

describe('normalizarPalavras', () => {
  it('tira pontuação, maiúsculas e aspas tipográficas', () => {
    expect(normalizarPalavras('Hello, World! "Nice" — to meet you...')).toEqual(['hello', 'world', 'nice', 'to', 'meet', 'you']);
  });

  it('abre as contrações', () => {
    expect(normalizarPalavras("I've been told it's fine, we're sure you'll go and they'd stay.")).toEqual([
      'i', 'have', 'been', 'told', 'it', 'is', 'fine', 'we', 'are', 'sure', 'you', 'will', 'go', 'and', 'they', 'would', 'stay',
    ]);
    expect(normalizarPalavras("I don't know, she isn't here, I can't, we won't, let's go")).toEqual([
      'i', 'do', 'not', 'know', 'she', 'is', 'not', 'here', 'i', 'can', 'not', 'we', 'will', 'not', 'let', 'us', 'go',
    ]);
  });

  it('aceita o apóstrofo curvo', () => {
    expect(normalizarPalavras('I’ve got it’s')).toEqual(['i', 'have', 'got', 'it', 'is']);
  });

  it('não confunde posse com "is"', () => {
    expect(normalizarPalavras("John's car")).toEqual(["john's", 'car']);
  });

  it('escreve números por extenso, ordinais, moeda e porcentagem', () => {
    expect(normalizarPalavras('I have 2 cats and 21 dogs')).toEqual(['i', 'have', 'two', 'cats', 'and', 'twenty', 'one', 'dogs']);
    expect(normalizarPalavras('the 1st, 2nd and 3rd of May 12th')).toEqual(['the', 'first', 'second', 'and', 'third', 'of', 'may', 'twelfth']);
    expect(normalizarPalavras('It costs $5 and 10%')).toEqual(['it', 'costs', 'five', 'dollars', 'and', 'ten', 'percent']);
    expect(normalizarPalavras('1,000 people and 3.5 hours')).toEqual(['one', 'thousand', 'people', 'and', 'three', 'point', 'five', 'hours']);
  });

  it('divide palavras com hífen e ignora hesitações e marcas do reconhecedor', () => {
    expect(normalizarPalavras('twenty-four, um, well-known [BLANK_AUDIO] (silence) uh')).toEqual(['twenty', 'four', 'well', 'known']);
  });

  it('texto vazio ou só pontuação não tem palavras', () => {
    expect(normalizarPalavras('')).toEqual([]);
    expect(normalizarPalavras(' ... ?! ')).toEqual([]);
  });
});

describe('compararFala', () => {
  const FRASE = "I've been working here for two years.";

  it('frase igual: todas certas, mesmo com maiúsculas, pontuação e "I have" no lugar de "I\'ve"', () => {
    for (const ouvido of [FRASE, "i've been working here for two years", 'I have been working here for 2 years']) {
      const c = compararFala(FRASE, ouvido);
      expect(c.certas).toBe(7);
      expect(c.total).toBe(7);
      expect(c.palavras.every((p) => p.estado === 'certa')).toBe(true);
      expect(c.extras).toEqual([]);
      expect(notaDe(c)).toBe('7 de 7');
    }
  });

  it('mantém a palavra como escrita na frase-alvo, com a pontuação', () => {
    const c = compararFala(FRASE, FRASE);
    expect(c.palavras.map((p) => p.texto)).toEqual(["I've", 'been', 'working', 'here', 'for', 'two', 'years.']);
  });

  it('marca as trocas e diz o que foi ouvido (o caso do desenho: 5 de 7)', () => {
    const c = compararFala(FRASE, "I've been walking here for two ears");
    expect(notaDe(c)).toBe('5 de 7');
    const erradas = c.palavras.filter((p) => p.estado !== 'certa');
    expect(erradas).toEqual([
      { texto: 'working', estado: 'diferente', ouvido: 'walking' },
      { texto: 'years.', estado: 'diferente', ouvido: 'ears' },
    ]);
  });

  it('palavra que não foi dita fica como "faltou"', () => {
    const c = compararFala(FRASE, "I've been working for two years");
    expect(c.palavras.find((p) => p.texto === 'here')?.estado).toBe('faltou');
    expect(c.certas).toBe(6);
    expect(c.total).toBe(7);
  });

  it('palavra a mais vai para "extras" e não derruba a nota', () => {
    const c = compararFala(FRASE, "I've been working here for about two years");
    expect(c.certas).toBe(7);
    expect(c.extras).toEqual(['about']);
  });

  it('contração dita separada ou errada só pesa na palavra certa', () => {
    const c = compararFala("I'm happy", 'I am sad');
    expect(c.palavras).toEqual([
      { texto: "I'm", estado: 'certa' },
      { texto: 'happy', estado: 'diferente', ouvido: 'sad' },
    ]);
    const d = compararFala("I'm happy", "ive happy");
    expect(d.palavras[0]?.estado).toBe('diferente');
    expect(d.palavras[0]?.ouvido).toBe('ive');
    expect(d.palavras[1]?.estado).toBe('certa');
  });

  it('número dito por extenso casa com o número escrito, nos dois sentidos', () => {
    expect(compararFala('I have 2 cats', 'I have two cats').certas).toBe(4);
    expect(compararFala('I have two cats', 'I have 2 cats').certas).toBe(4);
    expect(compararFala('It is the 3rd floor', "It's the third floor").certas).toBe(5);
  });

  it('nada ouvido: tudo "faltou" e vazio = true', () => {
    for (const ouvido of ['', '   ', '[BLANK_AUDIO]', '...']) {
      const c = compararFala('Nice to meet you', ouvido);
      expect(c.vazio).toBe(true);
      expect(c.certas).toBe(0);
      expect(c.palavras.every((p) => p.estado === 'faltou')).toBe(true);
    }
  });

  it('ordem trocada conta como erro nas duas palavras', () => {
    const c = compararFala('meet nice you', 'nice meet you');
    expect(c.certas).toBeLessThan(3);
    expect(c.palavras[2]?.estado).toBe('certa');
  });

  it('frase-alvo vazia não quebra', () => {
    const c = compararFala('', 'hello');
    expect(c.total).toBe(0);
    expect(c.extras).toEqual(['hello']);
  });

  it('ignora pontuação solta na frase-alvo (traço, reticências) ao contar as palavras', () => {
    const c = compararFala('Well — I think so...', 'well I think so');
    expect(c.total).toBe(4);
    expect(c.certas).toBe(4);
  });
});
