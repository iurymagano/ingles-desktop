import { describe, expect, it } from 'vitest';
import { LIMITE_ENTRADA, normalizarEntrada, validarResposta } from '../../src/main/tutor/esquema';
import { perguntarFalso } from '../../src/main/tutor/falso';

const valida = {
  entrada_idioma: 'pt',
  frase_en: 'Could I have the check, please?',
  traducao_pt: 'Posso pedir a conta, por favor?',
  trechos: [
    { en: 'Could I have', pt: 'Posso pedir' },
    { en: 'the check', pt: 'a conta', nota: 'Nos EUA, "check"; no Reino Unido, "bill".' },
  ],
  exemplos: [{ en: 'Can we get the check?', pt: 'Pode trazer a conta?' }],
};

describe('validarResposta', () => {
  it('aceita uma resposta no formato esperado', () => {
    const r = validarResposta(valida);
    expect(r).not.toBeNull();
    expect(r?.frase_en).toBe('Could I have the check, please?');
    expect(r?.trechos[1]?.nota).toContain('check');
    expect(r?.trechos[0]).not.toHaveProperty('nota');
  });

  it('limpa espaços repetidos e remove notas vazias', () => {
    const r = validarResposta({ ...valida, frase_en: '  Nice   to meet you ', trechos: [{ en: ' a ', pt: ' b ', nota: '   ' }] });
    expect(r?.frase_en).toBe('Nice to meet you');
    expect(r?.trechos[0]).toEqual({ en: 'a', pt: 'b' });
  });

  it.each([
    ['idioma desconhecido', { ...valida, entrada_idioma: 'es' }],
    ['frase vazia', { ...valida, frase_en: '   ' }],
    ['tradução ausente', { ...valida, traducao_pt: undefined }],
    ['trechos que não é lista', { ...valida, trechos: 'oi' }],
    ['trecho sem tradução', { ...valida, trechos: [{ en: 'a' }] }],
    ['exemplo com tipo errado', { ...valida, exemplos: [{ en: 1, pt: 2 }] }],
    ['null', null],
    ['texto solto', 'olá'],
  ])('rejeita %s', (_nome, entrada) => {
    expect(validarResposta(entrada)).toBeNull();
  });

  it('limita a 8 trechos e 3 exemplos', () => {
    const muitos = Array.from({ length: 10 }, (_, i) => ({ en: `a${i}`, pt: `b${i}` }));
    const r = validarResposta({ ...valida, trechos: muitos.slice(0, 12), exemplos: muitos.slice(0, 6) });
    expect(r?.trechos).toHaveLength(8);
    expect(r?.exemplos).toHaveLength(3);
  });

  it('aceita listas vazias (a tela esconde a seção)', () => {
    const r = validarResposta({ ...valida, trechos: [], exemplos: [] });
    expect(r?.trechos).toEqual([]);
  });
});

describe('normalizarEntrada', () => {
  it('apara e junta espaços', () => {
    expect(normalizarEntrada('  oi   tudo bem \n')).toBe('oi tudo bem');
  });
  it('recusa vazio, grande demais e não texto', () => {
    expect(normalizarEntrada('   ')).toBeNull();
    expect(normalizarEntrada('a'.repeat(LIMITE_ENTRADA + 1))).toBeNull();
    expect(normalizarEntrada('a'.repeat(LIMITE_ENTRADA))).not.toBeNull();
    expect(normalizarEntrada(42)).toBeNull();
  });
});

describe('tutor falso', () => {
  it('responde frases conhecidas com o formato validado', async () => {
    const r = await perguntarFalso("If someone says 'I am great!', how do you respond?");
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(validarResposta(r.resposta)).not.toBeNull();
      expect(r.resposta.trechos).toHaveLength(4);
    }
  });

  it('entende português e inglês na resposta genérica', async () => {
    const pt = await perguntarFalso('Onde fica o banheiro?');
    const en = await perguntarFalso('Where is the bathroom');
    expect(pt.ok && pt.resposta.entrada_idioma).toBe('pt');
    expect(en.ok && en.resposta.entrada_idioma).toBe('en');
    if (pt.ok) expect(validarResposta(pt.resposta)).not.toBeNull();
    if (en.ok) expect(validarResposta(en.resposta)).not.toBeNull();
  });

  it('simula erros de rede e de chave', async () => {
    const rede = await perguntarFalso('!erro-rede');
    const chave = await perguntarFalso('!erro-chave');
    expect(!rede.ok && rede.erro.codigo).toBe('rede');
    expect(!rede.ok && rede.erro.tentarDeNovo).toBe(true);
    expect(!chave.ok && chave.erro.codigo).toBe('sem-chave');
  });

  it('recusa entrada vazia', async () => {
    const r = await perguntarFalso('  ');
    expect(!r.ok && r.erro.codigo).toBe('entrada-invalida');
  });
});
