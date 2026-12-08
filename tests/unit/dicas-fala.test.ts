import { describe, expect, it } from 'vitest';
import { dicaDaPalavra, dicasDaFala, regraDaPalavra } from '../../src/shared/dicas-fala';

describe('dicaDaPalavra', () => {
  it('palavras com dica própria usam o texto feito à mão', () => {
    expect(dicaDaPalavra('years.', 'ears')).toContain('yirz');
    expect(dicaDaPalavra('working', 'walking')).toContain('ér');
  });

  it.each([
    ['mouth', 'th'],
    ['this', 'th-vozeado'],
    ['street', 's-inicial'],
    ['speak', 's-inicial'],
    ['wanted', 'ed'],
    ['played', 'ed'],
    ['house', 'h-inicial'],
    ['right', 'r-inicial'],
    ['yellow', 'y-inicial'],
    ['making', 'ing'],
    ['action', 'tion'],
    ['seat', 'i-longo'],
    ['big', 'i-curto'],
    ['change', 'ch'],
    ['fish', 'sh'],
    ['bad', 'consoante-final'],
  ])('%s -> regra %s', (palavra, regra) => {
    expect(regraDaPalavra(palavra)).toBe(regra);
    expect(dicaDaPalavra(palavra)).toBeTruthy();
  });

  it('th com voz e sem voz têm dicas diferentes', () => {
    expect(dicaDaPalavra('they')).toContain('com voz');
    expect(dicaDaPalavra('think')).toContain('sem voz');
  });

  it('"-ed" muda a dica conforme a letra antes', () => {
    expect(dicaDaPalavra('wanted')).toContain('"id"');
    expect(dicaDaPalavra('asked')).toContain('"t"');
    expect(dicaDaPalavra('called')).toContain('"d"');
  });

  it('exceções do "-ed" não recebem a dica do "-ed"', () => {
    expect(regraDaPalavra('hundred')).not.toBe('ed');
    expect(regraDaPalavra('need')).not.toBe('ed');
  });

  it('h mudo vem antes do h inicial', () => {
    expect(regraDaPalavra('hour')).toBe('h-mudo');
    expect(dicaDaPalavra('honest')).toContain('mudo');
  });

  it('"v" só ganha dica quando o "v" sumiu no que foi ouvido', () => {
    expect(regraDaPalavra('very', 'berry')).toBe('v');
    expect(regraDaPalavra('very', 'very')).not.toBe('v');
  });

  it('palavra sem nada útil não inventa dica', () => {
    expect(dicaDaPalavra('go')).toBeNull();
    expect(dicaDaPalavra('...')).toBeNull();
    expect(dicaDaPalavra('')).toBeNull();
  });
});

describe('dicasDaFala', () => {
  it('uma dica por palavra, sem repetir e respeitando o máximo', () => {
    const dicas = dicasDaFala(
      [
        { texto: 'years.', ouvido: 'ears' },
        { texto: 'working', ouvido: 'walking' },
        { texto: 'think', ouvido: 'sink' },
        { texto: 'three', ouvido: 'tree' },
      ],
      3,
    );
    expect(dicas.map((d) => d.palavra)).toEqual(['years', 'working', 'think']);
  });

  it('pula palavras sem dica e dicas repetidas', () => {
    const dicas = dicasDaFala([{ texto: 'go' }, { texto: 'think' }, { texto: 'thing' }]);
    expect(dicas.map((d) => d.palavra)).toEqual(['think']);
  });
});
