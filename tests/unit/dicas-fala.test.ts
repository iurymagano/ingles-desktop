import { describe, expect, it } from 'vitest';
import { dicaDaPalavra, dicaJaCoberta, dicasDaFala, regraDaPalavra } from '../../src/shared/dicas-fala';

describe('dicaDaPalavra', () => {
  it('palavras com dica própria usam o texto feito à mão', () => {
    expect(dicaDaPalavra('years.', 'ears')).toContain('yirz');
    expect(dicaDaPalavra('working', 'walking')).toContain('ér');
  });

  it('se o reconhecimento ouviu a palavra sem o final, a dica fala do final e não do começo', () => {
    const dica = dicaDaPalavra('years.', 'year') ?? '';
    expect(dica).toContain('"s" do final');
    expect(dica).not.toContain('engolir o y');
    expect(regraDaPalavra('years', 'year')).toBe('final-que-sumiu');
    expect(dicaDaPalavra('worked', 'work')).toContain('"-ed" do final');
    // Outra troca qualquer continua com a dica da palavra.
    expect(dicaDaPalavra('years', 'ears')).toContain('yirz');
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

describe('dicas do tutor e dicas locais não se repetem', () => {
  const erradas = [{ texto: 'the', ouvido: 'de' }, { texto: 'working', ouvido: 'walking' }];

  it('sem dica do tutor, a tabela local diz tudo (como antes)', () => {
    expect(dicasDaFala(erradas).map((d) => d.palavra)).toEqual(['the', 'working']);
    expect(dicasDaFala(erradas, 3, '   ').map((d) => d.palavra)).toEqual(['the', 'working']);
  });

  it('a dica do tutor que cita a própria palavra cala a local dessa palavra', () => {
    const tutor = 'O "or" de "working" é um som de "ér", não abra o "o".';
    expect(dicasDaFala(erradas, 3, tutor).map((d) => d.palavra)).toEqual(['the']);
  });

  it('a dica do tutor sobre o mesmo som ("th") cala a local do "the", mas não a de outra palavra', () => {
    const tutor = 'No "th" de "the", a ponta da língua encosta nos dentes de cima.';
    expect(dicasDaFala(erradas, 3, tutor).map((d) => d.palavra)).toEqual(['working']);
  });

  it('o mesmo assunto vale mesmo com acento e maiúsculas, e sem aspas para o som', () => {
    expect(dicaJaCoberta('think', dicaDaPalavra('think') ?? '', 'TH sem voz: língua entre os dentes.')).toBe(true);
    expect(dicaJaCoberta('wanted', dicaDaPalavra('wanted') ?? '', 'Fale o ÉR de "work".')).toBe(false);
  });

  it('dica do tutor sobre outra coisa não esconde a local', () => {
    const tutor = 'O "l" de "could" é mudo.';
    expect(dicasDaFala([{ texto: 'working', ouvido: 'walking' }], 3, tutor).map((d) => d.palavra)).toEqual(['working']);
  });

  it('uma palavra curta dentro de outra não conta como citada ("he" não está em "the")', () => {
    expect(dicaJaCoberta('he', 'qualquer', 'No "th" de "the" a língua encosta nos dentes.')).toBe(false);
  });
});
