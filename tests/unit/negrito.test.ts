import { describe, expect, it } from 'vitest';
import { partirNegrito } from '../../src/shared/negrito';

describe('partirNegrito', () => {
  it('texto sem marcação vem inteiro, sem negrito', () => {
    expect(partirNegrito('Use o passado.')).toEqual([{ texto: 'Use o passado.', negrito: false }]);
    expect(partirNegrito('')).toEqual([]);
  });

  it('marca só o que está entre **', () => {
    expect(partirNegrito('use **have been working** e **for** + tempo, não **am working**.')).toEqual([
      { texto: 'use ', negrito: false },
      { texto: 'have been working', negrito: true },
      { texto: ' e ', negrito: false },
      { texto: 'for', negrito: true },
      { texto: ' + tempo, não ', negrito: false },
      { texto: 'am working', negrito: true },
      { texto: '.', negrito: false },
    ]);
  });

  it('termo no começo ou no fim do texto', () => {
    expect(partirNegrito('**went**, não **go**')).toEqual([
      { texto: 'went', negrito: true },
      { texto: ', não ', negrito: false },
      { texto: 'go', negrito: true },
    ]);
  });

  it('marcador que não fecha vira texto comum, sem asteriscos soltos', () => {
    expect(partirNegrito('use **for + tempo')).toEqual([{ texto: 'use for + tempo', negrito: false }]);
    expect(partirNegrito('use **for** e **since')).toEqual([
      { texto: 'use ', negrito: false },
      { texto: 'for', negrito: true },
      { texto: ' e since', negrito: false },
    ]);
  });

  it('marcadores vazios somem e HTML do modelo continua sendo só texto', () => {
    expect(partirNegrito('a **** b')).toEqual([{ texto: 'a ', negrito: false }, { texto: ' b', negrito: false }]);
    expect(partirNegrito('**<img src=x onerror=alert(1)>**')).toEqual([{ texto: '<img src=x onerror=alert(1)>', negrito: true }]);
  });
});
