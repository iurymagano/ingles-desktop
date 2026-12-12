import { describe, expect, it, vi } from 'vitest';
import type { ConfigMain } from '../../src/main/config';
import { erroTutorDaFalha, perguntarPeloServidor, conversarPeloServidor, corrigirPeloServidor, type ContaParaTutor } from '../../src/main/conta/tutor-servidor';
import { perguntar, conversar, corrigir, escolherRota } from '../../src/main/tutor';
import { ERRO_PRECISA_ENTRAR } from '../../src/main/tutor/erros';
import { RESPOSTA_EXPLICAR, falha, http, ok, uso } from './ajuda-conta';
import type { ClienteServidorLike } from '../../src/main/conta/cliente';
import type { Falha, RetornoConta } from '../../src/main/conta/servico';

/** Conta falsa: roda o pedido com um cliente de mentira e devolve o que ele responder. */
function contaFalsa(resposta: Partial<ClienteServidorLike>, logada = true) {
  const aplicarUso = vi.fn();
  const aplicarLimite = vi.fn();
  const cliente = {
    explicar: () => Promise.resolve(ok({ resposta: RESPOSTA_EXPLICAR, uso: uso({ hoje: 4 }) })),
    conversar: () => Promise.resolve(ok({ resposta: {}, uso: uso({ hoje: 4 }) })),
    corrigir: () => Promise.resolve(ok({ resposta: {}, uso: uso({ hoje: 4 }) })),
    ...resposta,
  } as unknown as ClienteServidorLike;
  const conta = {
    logada: () => logada,
    aplicarUso,
    aplicarLimite,
    chamar: async <T>(fn: (c: ClienteServidorLike, t: string) => Promise<{ ok: true; valor: T } | { ok: false; falha: Falha }>): Promise<RetornoConta<T>> => {
      if (!logada) return { ok: false, falha: { tipo: 'sem-sessao' } };
      return fn(cliente, 'token') as Promise<RetornoConta<T>>;
    },
  } as unknown as ContaParaTutor & { logada(): boolean };
  return { conta, aplicarUso, aplicarLimite };
}

const config = (chave: string | null) => ({ obterChaveClaude: () => chave, modeloEfetivo: () => 'm' }) as unknown as ConfigMain;

describe('escolherRota', () => {
  it.each([
    [{ temChave: true, logada: true, falso: false }, 'claude'],
    [{ temChave: true, logada: false, falso: false }, 'claude'],
    [{ temChave: false, logada: true, falso: false }, 'servidor'],
    [{ temChave: false, logada: false, falso: false }, 'entrar'],
    [{ temChave: false, logada: false, falso: true }, 'falso'],
    [{ temChave: true, logada: false, falso: true }, 'falso'],
    // com login, o falso dos testes não esconde o servidor: o e2e passa pela conta de verdade
    [{ temChave: false, logada: true, falso: true }, 'servidor'],
  ] as const)('%j -> %s', (op, rota) => {
    expect(escolherRota(op)).toBe(rota);
  });
});

describe('perguntar, conversar e corrigir: o caminho de cada rota', () => {
  const falso = { INGLES_TUTOR: 'falso' } as NodeJS.ProcessEnv;
  const sem = {} as NodeJS.ProcessEnv;

  it('sem chave e sem login, pede para entrar (e não fala com ninguém)', async () => {
    const { conta } = contaFalsa({}, false);
    const esperado = { ok: false, erro: ERRO_PRECISA_ENTRAR };
    expect(await perguntar('Oi', config(null), sem, conta)).toEqual(esperado);
    expect(await conversar({}, config(null), sem, conta)).toEqual(esperado);
    expect(await corrigir('Oi', config(null), sem, conta)).toEqual(esperado);
    expect(await perguntar('Oi', config(null), sem)).toEqual(esperado);
  });

  it('com login e sem chave, usa o servidor', async () => {
    const { conta, aplicarUso } = contaFalsa({});
    const r = await perguntar('Oi, tudo bem?', config(null), sem, conta);
    expect(r).toMatchObject({ ok: true, resposta: { frase_en: 'Could I have the check, please?' } });
    expect(aplicarUso).toHaveBeenCalledWith(uso({ hoje: 4 }));
  });

  it('com chave própria e login, a chave vale primeiro: o servidor nem é chamado', async () => {
    const explicar = vi.fn();
    const { conta } = contaFalsa({ explicar });
    // chave própria + tutor falso: cai no falso, sem tocar no servidor
    const r = await perguntar('Hello there', config('chave-propria-de-teste'), falso, conta);
    expect(r.ok).toBe(true);
    expect(explicar).not.toHaveBeenCalled();
  });

  it('com o tutor falso e sem login, segue no falso (testes de sempre)', async () => {
    const r = await perguntar('Hello there', config(null), falso);
    expect(r.ok).toBe(true);
  });
});

describe('tutor pelo servidor', () => {
  it('confere a entrada antes de gastar um pedido', async () => {
    const explicar = vi.fn();
    const { conta } = contaFalsa({ explicar });
    expect(await perguntarPeloServidor('   ', conta)).toMatchObject({ ok: false, erro: { codigo: 'entrada-invalida' } });
    expect(await conversarPeloServidor('lixo', conta)).toMatchObject({ ok: false, erro: { codigo: 'entrada-invalida' } });
    expect(await corrigirPeloServidor('', conta)).toMatchObject({ ok: false, erro: { codigo: 'entrada-invalida' } });
    expect(explicar).not.toHaveBeenCalled();
  });

  it('não confia no formato: resposta fora do esquema vira erro, mas o uso já contado é aplicado', async () => {
    const { conta, aplicarUso } = contaFalsa({ explicar: () => Promise.resolve(ok({ resposta: { qualquer: 'coisa' }, uso: uso({ hoje: 7 }) })) });
    expect(await perguntarPeloServidor('Oi', conta)).toMatchObject({ ok: false, erro: { codigo: 'resposta-invalida', tentarDeNovo: true } });
    expect(aplicarUso).toHaveBeenCalledWith(uso({ hoje: 7 }));
  });

  it('limite atingido leva plano, tipo e uso para a tela e atualiza o uso', async () => {
    const limite = { plano: 'gratis' as const, tipo: 'dia' as const, uso: uso({ hoje: 10 }) };
    const { conta, aplicarLimite } = contaFalsa({
      explicar: () => Promise.resolve(falha(http(402, 'limite_atingido', { mensagem: 'Acabaram os pedidos de hoje.', limite }))),
    });
    expect(await perguntarPeloServidor('Oi', conta)).toEqual({
      ok: false,
      erro: { codigo: 'limite-atingido', mensagem: 'Acabaram os pedidos de hoje.', tentarDeNovo: false, limite },
    });
    expect(aplicarLimite).toHaveBeenCalledWith(limite);
  });

  it('sem sessão ou sessão vencida: precisa entrar', async () => {
    const { conta } = contaFalsa({}, false);
    expect(await perguntarPeloServidor('Oi', conta)).toEqual({ ok: false, erro: ERRO_PRECISA_ENTRAR });
  });
});

describe('erroTutorDaFalha', () => {
  it.each([
    [{ tipo: 'rede' as const }, 'rede', true],
    [{ tipo: 'timeout' as const }, 'timeout', true],
    [{ tipo: 'formato' as const }, 'resposta-invalida', true],
    [http(401, 'nao_autenticado'), 'precisa-entrar', false],
    [http(400, 'entrada_invalida'), 'entrada-invalida', false],
    [http(502, 'erro_ia'), 'resposta-invalida', true],
    [http(503, 'indisponivel'), 'rede', true],
    [http(418, 'desconhecido'), 'desconhecido', true],
  ] as const)('%j -> %s', (falhaEntrada, codigo, tentar) => {
    expect(erroTutorDaFalha(falhaEntrada)).toMatchObject({ codigo, tentarDeNovo: tentar });
  });

  it('muitos pedidos seguidos: espera o que o servidor mandou, ou 60 s', () => {
    expect(erroTutorDaFalha(http(429, 'muitas_tentativas', { esperarSegundos: 12 }))).toMatchObject({ codigo: 'limite', esperarSegundos: 12 });
    expect(erroTutorDaFalha(http(429, 'muitas_tentativas'))).toMatchObject({ esperarSegundos: 60 });
  });

  it('usa a mensagem pronta do servidor', () => {
    expect(erroTutorDaFalha(http(503, 'indisponivel', { mensagem: 'Voltamos já.' })).mensagem).toBe('Voltamos já.');
  });
});
