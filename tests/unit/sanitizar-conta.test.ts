import { describe, expect, it } from 'vitest';
import { sanitizar } from '../../src/main/tutor/sanitizar';

// Montado em partes para não parecer um token real.
const JWT = ['eyJhbGciOiJIUzI1NiJ9', 'eyJzdWIiOiJ0ZXN0ZSJ9', 'assinaturaDeTeste123'].join('.');

describe('sanitizar: tokens da conta', () => {
  it('mascara um JWT solto', () => {
    expect(sanitizar(`falhou com ${JWT} no meio`)).toBe('falhou com jwt-*** no meio');
  });

  it('mascara o valor dos campos de token em JSON e em texto', () => {
    expect(sanitizar('{"tokenAcesso":"abcdef123456","tokenRenovacao":"zyxwvu987654"}')).toBe('{"tokenAcesso":"***","tokenRenovacao":"***"}');
    expect(sanitizar('access_token=abcdef123456&refresh_token=zyxwvu987654')).toBe('access_token=***&refresh_token=***');
  });

  it('continua mascarando o cabeçalho Authorization', () => {
    expect(sanitizar('Authorization: Bearer abcdef123456')).not.toContain('abcdef123456');
  });

  it('não estraga texto comum', () => {
    expect(sanitizar('O token vence em 2 minutos')).toBe('O token vence em 2 minutos');
  });
});
