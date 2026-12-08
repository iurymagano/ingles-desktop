import { describe, expect, it, vi } from 'vitest';
import { pedirPermissaoMicrofone, permissaoConcedida } from '../../src/main/microfone';

function sistema(status: string, pede = true) {
  return {
    getMediaAccessStatus: vi.fn(() => status),
    askForMediaAccess: vi.fn(async () => pede),
  };
}

describe('pedirPermissaoMicrofone', () => {
  it('macOS: já liberado não pergunta de novo', async () => {
    const s = sistema('granted');
    expect(await pedirPermissaoMicrofone({ plataforma: 'darwin', sistema: s })).toBe('liberado');
    expect(s.askForMediaAccess).not.toHaveBeenCalled();
  });

  it('macOS: já negado não pergunta (o sistema não mostra o pedido outra vez)', async () => {
    const s = sistema('denied');
    expect(await pedirPermissaoMicrofone({ plataforma: 'darwin', sistema: s })).toBe('negado');
    expect(s.askForMediaAccess).not.toHaveBeenCalled();
  });

  it('macOS: ainda não decidido pergunta uma vez e devolve a resposta', async () => {
    const aceita = sistema('not-determined', true);
    expect(await pedirPermissaoMicrofone({ plataforma: 'darwin', sistema: aceita })).toBe('liberado');
    expect(aceita.askForMediaAccess).toHaveBeenCalledWith('microphone');
    const recusa = sistema('not-determined', false);
    expect(await pedirPermissaoMicrofone({ plataforma: 'darwin', sistema: recusa })).toBe('negado');
  });

  it('macOS: bloqueado por política é "indisponivel"', async () => {
    expect(await pedirPermissaoMicrofone({ plataforma: 'darwin', sistema: sistema('restricted') })).toBe('indisponivel');
  });

  it('Windows: só lê o estado; sem decisão deixa o getUserMedia tentar', async () => {
    const s = sistema('unknown');
    expect(await pedirPermissaoMicrofone({ plataforma: 'win32', sistema: s })).toBe('liberado');
    expect(s.askForMediaAccess).not.toHaveBeenCalled();
    expect(await pedirPermissaoMicrofone({ plataforma: 'win32', sistema: sistema('denied') })).toBe('negado');
  });

  it('Linux não consulta o sistema', async () => {
    const s = sistema('denied');
    expect(await pedirPermissaoMicrofone({ plataforma: 'linux', sistema: s })).toBe('liberado');
    expect(s.getMediaAccessStatus).not.toHaveBeenCalled();
  });

  it('nos testes (fala falsa) não pergunta nada ao sistema', async () => {
    const s = sistema('denied');
    expect(await pedirPermissaoMicrofone({ plataforma: 'darwin', sistema: s, falsa: true })).toBe('liberado');
    expect(s.getMediaAccessStatus).not.toHaveBeenCalled();
  });
});

describe('permissaoConcedida', () => {
  const base = { permissao: 'media', tipos: ['audio'], doChat: true };

  it('libera só gravar áudio, na janela do chat', () => {
    expect(permissaoConcedida(base)).toBe(true);
    expect(permissaoConcedida({ ...base, quadroPrincipal: true })).toBe(true);
  });

  it('nega câmera, áudio com vídeo e pedido sem tipo', () => {
    expect(permissaoConcedida({ ...base, tipos: ['video'] })).toBe(false);
    expect(permissaoConcedida({ ...base, tipos: ['audio', 'video'] })).toBe(false);
    expect(permissaoConcedida({ ...base, tipos: [] })).toBe(false);
    expect(permissaoConcedida({ ...base, tipos: undefined })).toBe(false);
  });

  it('nega qualquer outra janela e subquadros', () => {
    expect(permissaoConcedida({ ...base, doChat: false })).toBe(false);
    expect(permissaoConcedida({ ...base, quadroPrincipal: false })).toBe(false);
  });

  it('nega as outras permissões, mesmo no chat', () => {
    for (const permissao of ['notifications', 'geolocation', 'clipboard-read', 'display-capture', 'midi', 'openExternal']) {
      expect(permissaoConcedida({ ...base, permissao })).toBe(false);
    }
  });
});
