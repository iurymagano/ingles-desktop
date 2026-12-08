import { describe, expect, it, vi } from 'vitest';
import { MAX_AMOSTRAS_FALA } from '../../src/shared/audio-pcm';
import { ServicoFala, TEXTO_FALA_FALSA_PADRAO, falaFalsaAtiva } from '../../src/main/fala';
import type { MotorWhisper } from '../../src/main/fala/whisper';

function tom(n = 16_000): Float32Array {
  const a = new Float32Array(n);
  for (let i = 0; i < n; i++) a[i] = 0.3 * Math.sin(i / 20);
  return a;
}

function whisperFalso(opcoes: { texto?: string; carrega?: boolean; erro?: boolean } = {}) {
  let estado: 'inativo' | 'carregando' | 'pronto' | 'falhou' = 'inativo';
  const motor: MotorWhisper & { preparar: ReturnType<typeof vi.fn>; reconhecer: ReturnType<typeof vi.fn> } = {
    estado: () => estado,
    preparar: vi.fn(async () => {
      estado = opcoes.carrega === false ? 'falhou' : 'pronto';
    }),
    reconhecer: vi.fn(async () => {
      if (opcoes.erro) throw new Error('quebrou');
      return opcoes.texto ?? 'hello there';
    }),
  };
  return motor;
}

describe('falaFalsaAtiva', () => {
  it('só com INGLES_FALA=falsa', () => {
    expect(falaFalsaAtiva({ INGLES_FALA: 'falsa' })).toBe(true);
    expect(falaFalsaAtiva({ INGLES_FALA: '' })).toBe(false);
    expect(falaFalsaAtiva({})).toBe(false);
  });
});

describe('ServicoFala com a fala falsa', () => {
  it('devolve o texto padrão, o texto do ambiente ou o definido pelo teste, sem tocar no Whisper', async () => {
    const w = whisperFalso();
    const padrao = new ServicoFala({ whisper: w, env: { INGLES_FALA: 'falsa' } });
    expect(await padrao.reconhecer(tom())).toMatchObject({ ok: true, texto: TEXTO_FALA_FALSA_PADRAO });
    const amb = new ServicoFala({ whisper: w, env: { INGLES_FALA: 'falsa', INGLES_FALA_TEXTO: 'I have been here' } });
    expect(await amb.reconhecer(tom())).toMatchObject({ ok: true, texto: 'I have been here' });
    amb.definirTextoFalso('other words');
    expect(await amb.reconhecer(tom())).toMatchObject({ ok: true, texto: 'other words' });
    expect(w.reconhecer).not.toHaveBeenCalled();
    expect(w.preparar).not.toHaveBeenCalled();
    expect(padrao.status()).toEqual({ estado: 'pronta' });
    expect(padrao.preparar()).toEqual({ estado: 'pronta' });
  });
});

describe('ServicoFala com o Whisper', () => {
  const env = {};

  it('prepara o modelo, reconhece e devolve o texto com o tempo', async () => {
    const w = whisperFalso({ texto: 'Nice to meet you.' });
    const s = new ServicoFala({ whisper: w, env });
    const r = await s.reconhecer(tom());
    expect(r).toMatchObject({ ok: true, texto: 'Nice to meet you.' });
    expect(w.preparar).toHaveBeenCalled();
  });

  it('recusa áudio vazio ou longo demais sem chamar o modelo', async () => {
    const w = whisperFalso();
    const s = new ServicoFala({ whisper: w, env });
    expect((await s.reconhecer(new Float32Array(0))).ok).toBe(false);
    expect((await s.reconhecer(new Float32Array(MAX_AMOSTRAS_FALA + 1))).ok).toBe(false);
    expect(w.reconhecer).not.toHaveBeenCalled();
  });

  it('silêncio não vai para o modelo e a mensagem orienta', async () => {
    const w = whisperFalso();
    const s = new ServicoFala({ whisper: w, env });
    const r = await s.reconhecer(new Float32Array(16_000));
    expect(r).toMatchObject({ ok: false });
    expect(r.ok === false && r.mensagem).toContain('Não ouvi nada');
    expect(w.reconhecer).not.toHaveBeenCalled();
  });

  it('modelo que não carregou vira mensagem amigável (sem rede, por exemplo)', async () => {
    const s = new ServicoFala({ whisper: whisperFalso({ carrega: false }), env });
    const r = await s.reconhecer(tom());
    expect(r.ok).toBe(false);
    expect(r.ok === false && r.mensagem).toContain('internet');
    expect(s.status()).toEqual({ estado: 'indisponivel' });
  });

  it('erro na inferência vira mensagem amigável e é registrado sem vazar detalhes', async () => {
    const log = vi.fn();
    const s = new ServicoFala({ whisper: whisperFalso({ erro: true }), env, log });
    const r = await s.reconhecer(tom());
    expect(r).toEqual({ ok: false, mensagem: 'Não consegui reconhecer a fala. Tente de novo.' });
    expect(log).toHaveBeenCalledOnce();
  });

  it('preparar() dispara o carregamento e informa o estado', () => {
    const w = whisperFalso();
    const s = new ServicoFala({ whisper: w, env });
    expect(s.status()).toEqual({ estado: 'carregando' });
    s.preparar();
    expect(w.preparar).toHaveBeenCalledOnce();
  });
});
