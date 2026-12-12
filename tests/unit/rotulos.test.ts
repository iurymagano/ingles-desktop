import { describe, expect, it } from 'vitest';
import { rotuloMotor, textoEtiquetaVoz } from '../../src/shared/rotulos';
import { textoDoModelo } from '../../src/shared/microfone-textos';
import { VOZES_KOKORO } from '../../src/shared/vozes';
import type { MotorVoz } from '../../src/shared/tipos';

// O que aparece na tela não cita o nome do motor de voz nem do reconhecedor (isso fica em código, config e logs).
const NOME_TECNICO = /kokoro|whisper|fish/i;
const MOTORES: MotorVoz[] = ['kokoro', 'fish', 'sistema', 'say', 'spd-say', 'espeak-ng', 'powershell', 'falsa'];

describe('textos de voz na tela', () => {
  it('a etiqueta de cada motor usa termos simples', () => {
    for (const motor of MOTORES) {
      const rotulo = rotuloMotor(motor);
      expect(rotulo).not.toBeNull();
      expect(rotulo).not.toMatch(NOME_TECNICO);
    }
    expect(rotuloMotor('kokoro')).toBe('voz natural (baixada no computador)');
    expect(rotuloMotor('sistema')).toBe('voz do sistema');
    expect(textoEtiquetaVoz(null, 'kokoro')).toBe('Voz: voz natural (baixada no computador)');
  });

  it('o progresso do download da voz fala em "voz natural"', () => {
    expect(textoEtiquetaVoz({ estado: 'baixando', pct: 40 }, null)).toBe('Baixando a voz natural… 40%');
    expect(textoEtiquetaVoz({ estado: 'baixando' }, null)).toBe('Baixando a voz natural…');
    expect(textoEtiquetaVoz({ estado: 'carregando' }, null)).toBe('Preparando a voz natural…');
  });

  it('o download do reconhecimento de fala não cita o Whisper', () => {
    for (const estado of ['baixando', 'carregando'] as const) {
      expect(textoDoModelo(estado, 40) ?? '').not.toMatch(NOME_TECNICO);
    }
  });

  it('as vozes naturais têm rótulo amigável, sem o id técnico nem nome próprio', () => {
    expect(VOZES_KOKORO.map((v) => v.rotulo)).toEqual(['Feminina americana', 'Masculina americana', 'Feminina britânica', 'Masculina britânica']);
    for (const v of VOZES_KOKORO) {
      expect(v.rotulo).not.toContain(v.id);
      expect(v.rotulo).not.toMatch(/_/);
    }
  });
});
