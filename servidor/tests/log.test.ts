import { describe, expect, it } from 'vitest';
import { criarLog } from '../src/log';

function registrar() {
  const linhas: string[] = [];
  return { log: criarLog((l) => linhas.push(l)), linhas };
}

describe('log', () => {
  it('escreve uma linha JSON com nível, evento e os campos', () => {
    const { log, linhas } = registrar();
    log('info', 'tutor_ok', { tipo: 'explicar', plano: 'pro', mes: 3 });
    expect(JSON.parse(linhas[0] as string)).toEqual({ nivel: 'info', evento: 'tutor_ok', tipo: 'explicar', plano: 'pro', mes: 3 });
  });

  it('um campo chamado "evento" ou "nivel" não troca o nome do evento nem o nível', () => {
    const { log, linhas } = registrar();
    log('aviso', 'webhook_sem_conta', { evento: 'customer.subscription.deleted', nivel: 'info', assinatura: 'sub_1' });
    expect(JSON.parse(linhas[0] as string)).toEqual({ nivel: 'aviso', evento: 'webhook_sem_conta', assinatura: 'sub_1' });
  });

  it('mascara e-mail, chave e token que escapem num campo', () => {
    const { log, linhas } = registrar();
    log('erro', 'falha', { detalhe: 'erro com pessoa@exemplo.com e sk_live_abcdef123456 e eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.assinaturaaa' });
    expect(linhas[0]).not.toContain('pessoa@exemplo.com');
    expect(linhas[0]).not.toContain('sk_live_abcdef123456');
    expect(linhas[0]).not.toContain('eyJhbGci');
  });
});
