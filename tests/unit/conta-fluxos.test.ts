import { describe, expect, it } from 'vitest';
import type { Conta } from '../../src/shared/api-servidor';
import {
  ESPERA_BLOQUEIO_PADRAO_S,
  PAGAMENTO_INTERVALO_LENTO_MS,
  PAGAMENTO_INTERVALO_MS,
  PAGAMENTO_PRAZO_MS,
  TEXTO_CODIGO_ERRADO,
  TEXTO_EMAIL_INVALIDO,
  TEXTO_MUITAS_TENTATIVAS,
  TEXTO_SEM_SERVIDOR,
  dicaDoBloqueio,
  erroDeEntrar,
  fasePagamento,
  pagamentoConfirmado,
  proximaConsulta,
  rotuloDoReenvio,
  segundosAte,
  textoDoSucesso,
} from '../../src/shared/conta-fluxos';
import type { CodigoErroConta, ErroConta } from '../../src/shared/conta';

function erro(codigo: CodigoErroConta, extra: Partial<ErroConta> = {}): ErroConta {
  return { codigo, mensagem: 'x', tentarDeNovo: true, ...extra };
}
function conta(parcial: Partial<Conta> = {}): Conta {
  return {
    email: 'ana@exemplo.com',
    plano: 'pro',
    uso: { hoje: 0, limiteDia: null, mes: 12, limiteMes: 1500, renovaEm: '2027-01-01T03:00:00.000Z' },
    assinatura: { plano: 'pro', ciclo: 'mensal', status: 'ativa', ateEm: '2027-01-12T15:00:00.000Z' },
    tutorAvancado: false,
    ...parcial,
  };
}

describe('erros da tela de Entrar', () => {
  it('código errado ou vencido pinta as casas', () => {
    expect(erroDeEntrar(erro('codigo-invalido'), 'codigo')).toEqual({ tipo: 'codigo', texto: TEXTO_CODIGO_ERRADO });
  });
  it('entrada inválida vale por etapa: e-mail torto ou código torto', () => {
    expect(erroDeEntrar(erro('entrada-invalida'), 'email')).toEqual({ tipo: 'email', texto: TEXTO_EMAIL_INVALIDO });
    expect(erroDeEntrar(erro('entrada-invalida'), 'codigo')).toEqual({ tipo: 'codigo', texto: TEXTO_CODIGO_ERRADO });
  });
  it('muitas tentativas usa o Retry-After do servidor, ou 60 s', () => {
    expect(erroDeEntrar(erro('muitas-tentativas', { esperarSegundos: 90 }), 'email')).toEqual({
      tipo: 'bloqueio',
      texto: TEXTO_MUITAS_TENTATIVAS,
      esperarSegundos: 90,
    });
    expect(erroDeEntrar(erro('muitas-tentativas'), 'codigo').esperarSegundos).toBe(ESPERA_BLOQUEIO_PADRAO_S);
    expect(ESPERA_BLOQUEIO_PADRAO_S).toBe(60);
  });
  it('espera quebrada vira pelo menos 1 s, arredondada para cima', () => {
    expect(erroDeEntrar(erro('muitas-tentativas', { esperarSegundos: 0 }), 'email').esperarSegundos).toBe(1);
    expect(erroDeEntrar(erro('muitas-tentativas', { esperarSegundos: 1.2 }), 'email').esperarSegundos).toBe(2);
  });
  it('rede, tempo esgotado, servidor fora e o resto viram o aviso de internet', () => {
    for (const c of ['rede', 'timeout', 'indisponivel', 'desconhecido', 'url-invalida', 'nao-logada', 'sem-assinatura'] as const) {
      expect(erroDeEntrar(erro(c), 'email')).toEqual({ tipo: 'servidor', texto: TEXTO_SEM_SERVIDOR });
    }
  });
  it('dica do botão travado e rótulo do reenvio', () => {
    expect(dicaDoBloqueio(60)).toBe('O botão volta em 1:00.');
    expect(rotuloDoReenvio(42)).toBe('Reenviar código em 0:42');
    expect(rotuloDoReenvio(0)).toBe('Reenviar código');
  });
  it('segundos até o fim, nunca negativos', () => {
    expect(segundosAte(10_000, 0)).toBe(10);
    expect(segundosAte(10_000, 9_001)).toBe(1);
    expect(segundosAte(10_000, 20_000)).toBe(0);
  });
});

describe('volta do pagamento', () => {
  it('só vale como pago com assinatura ativa num plano pago', () => {
    expect(pagamentoConfirmado(conta())).toBe(true);
    expect(pagamentoConfirmado(conta({ assinatura: { plano: 'pro', ciclo: 'mensal', status: 'pendente', ateEm: null } }))).toBe(false);
    expect(pagamentoConfirmado(conta({ plano: 'gratis', assinatura: null }))).toBe(false);
    expect(pagamentoConfirmado(null)).toBe(false);
  });
  it('confirmando até 2 min, depois demora; sucesso ganha de tudo', () => {
    const pendente = conta({ plano: 'gratis', assinatura: null });
    expect(fasePagamento(pendente, 0)).toBe('confirmando');
    expect(fasePagamento(pendente, PAGAMENTO_PRAZO_MS - 1)).toBe('confirmando');
    expect(fasePagamento(pendente, PAGAMENTO_PRAZO_MS)).toBe('demora');
    expect(fasePagamento(conta(), PAGAMENTO_PRAZO_MS * 3)).toBe('sucesso');
    expect(fasePagamento(null, 0)).toBe('confirmando');
  });
  it('consulta a cada 3 s, depois a cada 30 s só se ainda espera, e para no sucesso', () => {
    expect(PAGAMENTO_INTERVALO_MS).toBe(3000);
    expect(PAGAMENTO_PRAZO_MS).toBe(120_000);
    expect(PAGAMENTO_INTERVALO_LENTO_MS).toBe(30_000);
    expect(proximaConsulta('confirmando', true)).toBe(3000);
    expect(proximaConsulta('confirmando', false)).toBe(3000);
    expect(proximaConsulta('demora', true)).toBe(30_000);
    expect(proximaConsulta('demora', false)).toBeNull();
    expect(proximaConsulta('sucesso', true)).toBeNull();
  });
});

describe('texto do sucesso', () => {
  it('Pro mensal', () => {
    expect(textoDoSucesso(conta())).toEqual({
      titulo: 'Você agora é Pro.',
      texto: 'Seu plano mensal está ativo. A próxima cobrança é em 12/01/2027.',
      ganhos: ['Uso justo de 1500 pedidos por mês', 'Sem o limite de 10 pedidos por dia'],
    });
  });
  it('Fluente anual', () => {
    const t = textoDoSucesso(
      conta({ plano: 'fluente', assinatura: { plano: 'fluente', ciclo: 'anual', status: 'ativa', ateEm: '2027-12-12T15:00:00.000Z' } }),
    );
    expect(t.titulo).toBe('Você agora é Fluente.');
    expect(t.texto).toBe('Seu plano anual está ativo. A próxima cobrança é em 12/12/2027.');
    expect(t.ganhos).toEqual(['Tutor avançado nos primeiros 600 pedidos do mês', 'Uso justo de 3000 pedidos por mês']);
  });
  it('sem data da próxima cobrança a frase continua inteira', () => {
    const t = textoDoSucesso(conta({ assinatura: { plano: 'pro', ciclo: 'mensal', status: 'ativa', ateEm: null } }));
    expect(t.texto).toBe('Seu plano mensal está ativo.');
  });
});
