import { describe, expect, it } from 'vitest';
import { segmentarCorrecao } from '../../src/shared/correcao';

describe('segmentarCorrecao', () => {
  it('destaca o "depois" de cada mudança, na ordem do texto', () => {
    const s = segmentarCorrecao("I've been working here for two years.", [
      { antes: 'am working', depois: "I've been working", porque_pt: 'x' },
      { antes: 'since', depois: 'for', porque_pt: 'y' },
    ]);
    expect(s.map((x) => x.texto).join('')).toBe("I've been working here for two years.");
    expect(s.filter((x) => x.novo).map((x) => x.texto)).toEqual(["I've been working", 'for']);
  });

  it('sem mudanças devolve o texto inteiro sem destaque', () => {
    expect(segmentarCorrecao('All good.', [])).toEqual([{ texto: 'All good.', novo: false }]);
  });

  it('mudança que não aparece no texto é ignorada', () => {
    const s = segmentarCorrecao('Hello there.', [{ antes: 'a', depois: 'zzz', porque_pt: 'x' }]);
    expect(s).toEqual([{ texto: 'Hello there.', novo: false }]);
  });
});
