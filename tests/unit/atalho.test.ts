import { describe, expect, it } from 'vitest';
import {
  MAX_TEXTO_EXPLICAR,
  aceleradorDoTeclado,
  atalhoPadrao,
  mensagemEmUso,
  prepararTextoCopiado,
  rotuloDoAtalho,
  textoDoEstadoAtalho,
  validarAtalho,
} from '../../src/shared/atalho';

describe('atalho padrão', () => {
  it('é Option+Command+E no Mac e Ctrl+Alt+E nos outros', () => {
    expect(atalhoPadrao('darwin')).toBe('Alt+Command+E');
    expect(atalhoPadrao('win32')).toBe('Control+Alt+E');
    expect(atalhoPadrao('linux')).toBe('Control+Alt+E');
  });

  it('o padrão de cada sistema passa na própria validação', () => {
    for (const p of ['darwin', 'win32', 'linux']) {
      expect(validarAtalho(atalhoPadrao(p), p)).toEqual({ ok: true, acelerador: atalhoPadrao(p) });
    }
  });
});

describe('validarAtalho: aceita e normaliza', () => {
  it.each([
    ['Ctrl+Alt+E', 'win32', 'Control+Alt+E'],
    ['ctrl + alt + e', 'linux', 'Control+Alt+E'],
    ['Alt+Ctrl+E', 'linux', 'Control+Alt+E'],
    ['Cmd+Option+E', 'darwin', 'Alt+Command+E'],
    ['⌥⌘E', 'darwin', 'Alt+Command+E'],
    ['⌃⌥⇧K', 'darwin', 'Control+Alt+Shift+K'],
    ['Option+Shift+7', 'darwin', 'Alt+Shift+7'],
    ['CommandOrControl+Shift+Y', 'darwin', 'Shift+Command+Y'],
    ['CommandOrControl+Shift+Y', 'win32', 'Control+Shift+Y'],
    ['Ctrl+Alt+Space', 'win32', 'Control+Alt+Space'],
    ['Ctrl+Alt+Espaço', 'win32', 'Control+Alt+Space'],
    ['Ctrl+Shift+F9', 'linux', 'Control+Shift+F9'],
    ['Alt+F10', 'win32', 'Alt+F10'],
    ['Control+Control+Alt+E', 'win32', 'Control+Alt+E'],
  ])('%s em %s vira %s', (entrada, plataforma, esperado) => {
    expect(validarAtalho(entrada, plataforma)).toEqual({ ok: true, acelerador: esperado });
  });
});

describe('validarAtalho: recusa com uma mensagem clara', () => {
  const recusa = (entrada: string, plataforma: string): string => {
    const r = validarAtalho(entrada, plataforma);
    if (r.ok) throw new Error(`devia recusar ${entrada}`);
    return r.mensagem;
  };

  it('vazio', () => {
    expect(recusa('', 'win32')).toContain('Digite uma combinação');
    expect(recusa('   ', 'darwin')).toContain('⌥⌘E');
    expect(recusa('  ', 'win32')).toContain('Ctrl+Alt+E');
  });

  it('só modificadores, sem a tecla final', () => {
    expect(recusa('Ctrl+Alt', 'win32')).toContain('Falta a tecla final');
  });

  it('duas teclas finais', () => {
    expect(recusa('Ctrl+Alt+E+R', 'win32')).toContain('só uma tecla');
  });

  it('tecla ou palavra desconhecida', () => {
    expect(recusa('Ctrl+Alt+Banana', 'win32')).toContain('"Banana"');
    expect(recusa('Ctrl+Alt+F25', 'win32')).toContain('"F25"');
    expect(recusa('Ctrl+Alt+Escape', 'win32')).toContain('"Escape"');
    expect(recusa('Alt+Tab', 'win32')).toContain('"Tab"');
    expect(recusa('Ctrl+Alt+Delete', 'win32')).toContain('"Delete"');
  });

  it('sem Ctrl, Alt ou Command (Shift sozinho atrapalha a digitação)', () => {
    expect(recusa('E', 'win32')).toContain('Inclua Ctrl, Alt');
    expect(recusa('Shift+E', 'linux')).toContain('Inclua Ctrl, Alt');
    expect(recusa('Shift+E', 'darwin')).toContain('Command');
  });

  it('um modificador só, com letra ou número, pega atalho comum de outro app', () => {
    expect(recusa('Ctrl+C', 'win32')).toContain('pelo menos dois');
    expect(recusa('Alt+E', 'darwin')).toContain('pelo menos dois');
    expect(recusa('Command+Q', 'darwin')).toContain('pelo menos dois');
  });

  it('Command fora do Mac', () => {
    expect(recusa('Cmd+Alt+E', 'win32')).toContain('não serve aqui');
    expect(recusa('Meta+Alt+E', 'linux')).toContain('não serve aqui');
  });

  it('combinações do sistema', () => {
    expect(recusa('Alt+F4', 'linux')).toContain('já é usado pelo sistema');
    expect(recusa('Ctrl+Command+Q', 'darwin')).toContain('⌃⌘Q');
    expect(recusa('Command+Shift+4', 'darwin')).toContain('já é usado pelo sistema');
    expect(recusa('Ctrl+Alt+T', 'linux')).toContain('Ctrl+Alt+T');
  });

  it('uma combinação reservada no Mac não é reservada no Windows', () => {
    expect(validarAtalho('Ctrl+Alt+T', 'win32')).toEqual({ ok: true, acelerador: 'Control+Alt+T' });
  });
});

describe('rotuloDoAtalho', () => {
  it('símbolos no Mac', () => {
    expect(rotuloDoAtalho('Alt+Command+E', 'darwin')).toBe('⌥⌘E');
    expect(rotuloDoAtalho('Control+Alt+Shift+Space', 'darwin')).toBe('⌃⌥⇧Espaço');
  });
  it('nomes nos outros sistemas', () => {
    expect(rotuloDoAtalho('Control+Alt+E', 'win32')).toBe('Ctrl+Alt+E');
    expect(rotuloDoAtalho('Control+Alt+Space', 'linux')).toBe('Ctrl+Alt+Espaço');
  });
});

describe('textoDoEstadoAtalho', () => {
  it('cada estado tem tom e texto próprios, com a combinação no texto', () => {
    const ativo = textoDoEstadoAtalho('ativo', '⌥⌘E');
    expect(ativo.tom).toBe('ok');
    expect(ativo.texto).toContain('⌥⌘E');

    const uso = textoDoEstadoAtalho('em-uso', 'Ctrl+Alt+E');
    expect(uso.tom).toBe('erro');
    expect(uso.texto).toContain('Outro app já usa Ctrl+Alt+E');

    const wayland = textoDoEstadoAtalho('wayland', 'Ctrl+Alt+E');
    expect(wayland.tom).toBe('aviso');
    expect(wayland.texto).toContain('Wayland');
    expect(wayland.texto).toContain('bandeja');
  });

  it('a mensagem de recusa fala da combinação', () => {
    expect(mensagemEmUso('⌥⌘E')).toBe('Outro app já usa ⌥⌘E. Escolha outra combinação.');
  });
});

describe('prepararTextoCopiado', () => {
  it('arruma espaços e quebras de linha', () => {
    expect(prepararTextoCopiado('  Nice\n\n to   meet\tyou \n')).toBe('Nice to meet you');
  });

  it('sem texto (vazio, só espaços, não é texto) devolve null', () => {
    expect(prepararTextoCopiado('')).toBeNull();
    expect(prepararTextoCopiado(' \n\t ')).toBeNull();
    expect(prepararTextoCopiado(undefined)).toBeNull();
    expect(prepararTextoCopiado(42)).toBeNull();
  });

  it('corta no limite, numa palavra inteira quando dá', () => {
    const longo = 'palavra '.repeat(200);
    const r = prepararTextoCopiado(longo);
    expect(r).not.toBeNull();
    expect((r as string).length).toBeLessThanOrEqual(MAX_TEXTO_EXPLICAR);
    expect(r).toMatch(/palavra$/);
  });

  it('um texto sem espaços é cortado seco no limite, sem partir um emoji ao meio', () => {
    const r = prepararTextoCopiado('a'.repeat(499) + '😀😀', 500) as string;
    expect(r.length).toBe(499);
    const colado = prepararTextoCopiado('x'.repeat(1000), 500) as string;
    expect(colado.length).toBe(500);
  });
});

describe('aceleradorDoTeclado (gravar o atalho apertando as teclas)', () => {
  const t = (code: string, extra: Partial<{ ctrl: boolean; alt: boolean; shift: boolean; meta: boolean }> = {}) => ({
    ctrl: false,
    alt: false,
    shift: false,
    meta: false,
    code,
    ...extra,
  });

  it('monta a combinação pelo código da tecla, não pelo que Option escreve', () => {
    expect(aceleradorDoTeclado(t('KeyE', { alt: true, meta: true }))).toBe('Alt+Command+E');
    expect(aceleradorDoTeclado(t('KeyE', { ctrl: true, alt: true }))).toBe('Control+Alt+E');
    expect(aceleradorDoTeclado(t('Digit7', { ctrl: true, alt: true, shift: true }))).toBe('Control+Alt+Shift+7');
    expect(aceleradorDoTeclado(t('Space', { ctrl: true, alt: true }))).toBe('Control+Alt+Space');
  });

  it('uma tecla F vale com um modificador só', () => {
    expect(aceleradorDoTeclado(t('F9', { ctrl: true }))).toBe('Control+F9');
  });

  it('deixa passar o que é digitação ou atalho comum de edição (null)', () => {
    expect(aceleradorDoTeclado(t('KeyE'))).toBeNull();
    expect(aceleradorDoTeclado(t('KeyC', { ctrl: true }))).toBeNull();
    expect(aceleradorDoTeclado(t('KeyV', { meta: true }))).toBeNull();
    expect(aceleradorDoTeclado(t('KeyE', { shift: true }))).toBeNull();
    expect(aceleradorDoTeclado(t('Tab', { ctrl: true, alt: true }))).toBeNull();
    expect(aceleradorDoTeclado(t('AltLeft', { alt: true, ctrl: true }))).toBeNull();
  });

  it('o que ele monta passa na validação', () => {
    const combo = aceleradorDoTeclado(t('KeyK', { ctrl: true, alt: true })) as string;
    expect(validarAtalho(combo, 'win32')).toEqual({ ok: true, acelerador: 'Control+Alt+K' });
  });
});
