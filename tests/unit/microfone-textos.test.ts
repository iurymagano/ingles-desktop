import { describe, expect, it } from 'vitest';
import { avisoDePermissao, legendaDaNota, textoDoModelo } from '../../src/shared/microfone-textos';

describe('avisoDePermissao', () => {
  it('diz onde liberar em cada sistema', () => {
    expect(avisoDePermissao('negado', 'darwin').texto).toContain('Ajustes do Sistema');
    expect(avisoDePermissao('negado', 'win32').texto).toContain('Configurações');
    expect(avisoDePermissao('negado', 'linux').texto).toContain('configurações de privacidade e som');
    expect(avisoDePermissao('negado', 'darwin').titulo).toBe('Microfone bloqueado');
  });

  it('sem microfone não manda mexer em permissão', () => {
    const a = avisoDePermissao('indisponivel', 'darwin');
    expect(a.titulo).toBe('Sem microfone');
    expect(a.texto).not.toContain('Ajustes');
  });
});

describe('legendaDaNota', () => {
  it('concorda no singular e no plural', () => {
    expect(legendaDaNota(1, 1)).toBe('palavra bem pronunciada');
    expect(legendaDaNota(0, 1)).toBe('palavra para treinar');
    expect(legendaDaNota(5, 7)).toBe('palavras bem pronunciadas');
    expect(legendaDaNota(1, 7)).toBe('palavra bem pronunciada');
  });

  it('comemora quando tudo está certo', () => {
    expect(legendaDaNota(7, 7)).toContain('Tudo certo');
  });
});

describe('textoDoModelo', () => {
  it('mostra o progresso só enquanto baixa ou carrega', () => {
    expect(textoDoModelo('baixando', 41.6)).toBe('Baixando o modelo de reconhecimento (42%)');
    expect(textoDoModelo('baixando')).toBe('Baixando o modelo de reconhecimento');
    expect(textoDoModelo('baixando', 0)).toBe('Baixando o modelo de reconhecimento');
    expect(textoDoModelo('carregando')).toBe('Preparando o reconhecimento de fala');
    expect(textoDoModelo('pronta')).toBeNull();
    expect(textoDoModelo('indisponivel')).toBeNull();
  });
});
