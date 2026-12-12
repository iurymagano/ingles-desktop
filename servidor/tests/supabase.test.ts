import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { AuthSupabase } from '../src/auth/supabase';
import { BancoSupabase } from '../src/banco/supabase';
import { ErroApi } from '../src/erros';

/** Erro como o supabase-js devolve: `status` HTTP, `code` e uma mensagem que pode citar dados da pessoa. */
const erroAuth = (status: number | undefined, extra: Record<string, unknown> = {}) => ({
  name: 'AuthApiError',
  message: 'mensagem com pessoa@exemplo.com e o código 123456',
  status,
  code: 'algum_codigo',
  ...extra,
});

function authCom(resposta: Record<string, unknown>) {
  const cliente = { auth: { ...resposta, admin: { signOut: resposta.signOut, deleteUser: resposta.deleteUser } } } as unknown as SupabaseClient;
  return new AuthSupabase(cliente, () => cliente);
}

const SESSAO = {
  access_token: 'acesso',
  refresh_token: 'renovacao',
  expires_in: 3600,
  expires_at: Math.floor(Date.parse('2026-12-12T16:00:00Z') / 1000),
  user: { id: 'u1', email: 'Pessoa@Exemplo.com' },
};

describe('AuthSupabase', () => {
  it('entrar traduz a sessão e põe o e-mail em minúsculas', async () => {
    const auth = authCom({ verifyOtp: async () => ({ data: { user: SESSAO.user, session: SESSAO }, error: null }) });
    expect(await auth.entrar('pessoa@exemplo.com', '123456')).toEqual({
      usuario: { id: 'u1', email: 'pessoa@exemplo.com' },
      sessao: { tokenAcesso: 'acesso', tokenRenovacao: 'renovacao', expiraEm: '2026-12-12T16:00:00.000Z' },
    });
  });

  it('código errado ou vencido (4xx) vira codigo_invalido; 429 vira muitas_tentativas com espera', async () => {
    const errado = authCom({ verifyOtp: async () => ({ data: {}, error: erroAuth(403) }) });
    await expect(errado.entrar('a@b.com', '000000')).rejects.toMatchObject({ codigo: 'codigo_invalido' });

    const limite = authCom({ verifyOtp: async () => ({ data: {}, error: erroAuth(429) }) });
    const erro = await limite.entrar('a@b.com', '000000').catch((e) => e);
    expect(erro).toBeInstanceOf(ErroApi);
    expect(erro).toMatchObject({ codigo: 'muitas_tentativas', esperarSegundos: 60 });
  });

  it('falha do serviço (5xx, sem status) vira erro comum, sem o e-mail nem o código na mensagem', async () => {
    for (const status of [500, 502, undefined]) {
      const auth = authCom({ verifyOtp: async () => ({ data: {}, error: erroAuth(status) }) });
      const erro = await auth.entrar('pessoa@exemplo.com', '123456').catch((e) => e);
      expect(erro).toBeInstanceOf(Error);
      expect(erro).not.toBeInstanceOf(ErroApi);
      expect(erro.message).not.toContain('pessoa@exemplo.com');
      expect(erro.message).not.toContain('123456');
    }
  });

  it('enviarCodigo: 429 do Auth vira muitas_tentativas; outros erros viram erro comum', async () => {
    let chamado: unknown;
    const ok = authCom({ signInWithOtp: async (p: unknown) => ((chamado = p), { data: {}, error: null }) });
    await ok.enviarCodigo('a@b.com');
    expect(chamado).toEqual({ email: 'a@b.com', options: { shouldCreateUser: true } });

    const limite = authCom({ signInWithOtp: async () => ({ data: {}, error: erroAuth(429) }) });
    await expect(limite.enviarCodigo('a@b.com')).rejects.toMatchObject({ codigo: 'muitas_tentativas', esperarSegundos: 60 });
    const fora = authCom({ signInWithOtp: async () => ({ data: {}, error: erroAuth(500) }) });
    await expect(fora.enviarCodigo('a@b.com')).rejects.not.toBeInstanceOf(ErroApi);
  });

  it('validar: token ruim dá null; falha do serviço propaga', async () => {
    const bom = authCom({ getUser: async () => ({ data: { user: SESSAO.user }, error: null }) });
    expect(await bom.validar('t')).toEqual({ id: 'u1', email: 'pessoa@exemplo.com' });
    const ruim = authCom({ getUser: async () => ({ data: { user: null }, error: erroAuth(401) }) });
    expect(await ruim.validar('t')).toBeNull();
    const fora = authCom({ getUser: async () => ({ data: { user: null }, error: erroAuth(503) }) });
    await expect(fora.validar('t')).rejects.toThrow(/auth: conferir token falhou/);
  });

  it('excluirUsuario apaga de verdade (sem "soft delete"); usuário que já sumiu (404) não é erro; falha do serviço propaga', async () => {
    let chamado: unknown[] = [];
    const ok = authCom({ deleteUser: async (...args: unknown[]) => ((chamado = args), { data: {}, error: null }) });
    await ok.excluirUsuario('u1');
    expect(chamado).toEqual(['u1', false]);

    const jaSumiu = authCom({ deleteUser: async () => ({ data: {}, error: erroAuth(404) }) });
    await expect(jaSumiu.excluirUsuario('u1')).resolves.toBeUndefined();

    const fora = authCom({ deleteUser: async () => ({ data: {}, error: erroAuth(500) }) });
    const erro = await fora.excluirUsuario('u1').catch((e) => e);
    expect(erro).toBeInstanceOf(Error);
    expect(erro).not.toBeInstanceOf(ErroApi);
    expect(erro.message).toMatch(/^auth: excluir usuário falhou/);
    expect(erro.message).not.toContain('pessoa@exemplo.com');
  });

  it('renovar: refresh token ruim vira nao_autenticado', async () => {
    const ruim = authCom({ refreshSession: async () => ({ data: {}, error: erroAuth(400) }) });
    await expect(ruim.renovar('x')).rejects.toMatchObject({ codigo: 'nao_autenticado' });
  });
});

describe('BancoSupabase', () => {
  /** Cliente que devolve um erro do Postgres, como o supabase-js faz. */
  function bancoComErro() {
    const resultado = { data: null, error: { code: '42501', message: 'detalhe com pessoa@exemplo.com', details: 'linha: pessoa@exemplo.com' } };
    const cadeia: Record<string, unknown> = {};
    for (const metodo of ['select', 'eq', 'upsert', 'update', 'delete', 'returns', 'single', 'maybeSingle']) cadeia[metodo] = () => cadeia;
    cadeia.then = (ok: (v: unknown) => unknown) => Promise.resolve(resultado).then(ok);
    const cliente = { from: () => cadeia, rpc: async () => resultado } as unknown as SupabaseClient;
    return new BancoSupabase(cliente);
  }

  it('erro do banco vira Error só com o contexto e o código, sem os dados da linha', async () => {
    const banco = bancoComErro();
    const chamadas = [
      () => banco.buscarConta('c1'),
      () => banco.registrarPedido('c1', '2026-12-12', { limiteDia: 10, limiteMes: null }),
      () => banco.registrarEvento('evt_1'),
      () => banco.esperaDoBloqueio('h1', new Date('2026-12-12T15:00:00Z')),
      () => banco.registrarFalha('h1', new Date('2026-12-12T15:00:00Z'), { maximo: 5, janelaSegundos: 900, bloqueioSegundos: 900 }),
      () => banco.limparFalhas('h1'),
      () => banco.salvarAssinatura({ id: 's', contaId: 'c', plano: 'pro', ciclo: 'mensal', status: 'ativa', ateEm: null, atrasadaDesde: null, atualizadaEm: '2026-12-12T00:00:00.000Z' }),
    ];
    for (const chamar of chamadas) {
      const erro = await chamar().catch((e) => e);
      expect(erro).toBeInstanceOf(Error);
      expect(erro.message).toMatch(/^banco: .* falhou \(42501\)$/);
      expect(erro.message).not.toContain('pessoa@exemplo.com');
    }
  });

  it('excluirConta apaga a linha da conta (as assinaturas e contadores saem em cascata) e propaga erro', async () => {
    const chamadas: unknown[][] = [];
    const cadeia = {
      delete: () => ({ eq: (...args: unknown[]) => (chamadas.push(args), Promise.resolve({ data: null, error: null })) }),
    };
    const banco = new BancoSupabase({ from: (tabela: string) => (chamadas.push([tabela]), cadeia) } as unknown as SupabaseClient);
    await banco.excluirConta('c1');
    expect(chamadas).toEqual([['contas'], ['id', 'c1']]);

    await expect(bancoComErro().excluirConta('c1')).rejects.toThrow(/^banco: excluir conta falhou \(42501\)$/);
  });

  it('traduz as colunas e chama as funções SQL com os nomes e parâmetros certos', async () => {
    const chamadas: Array<[string, unknown]> = [];
    const respostas: Record<string, unknown> = {
      registrar_pedido: [{ permitido: false, bloqueio: 'dia', hoje: 10, mes: 12 }],
      registrar_codigo: [{ permitido: false, motivo: 'minuto', espera: 42 }],
      registrar_evento: true,
      espera_login: 30,
      registrar_falha_login: 900,
      limpar_falhas_login: null,
      ler_uso: [{ hoje: 1, mes: 2 }],
    };
    const cliente = {
      rpc: async (nome: string, params: unknown) => (chamadas.push([nome, params]), { data: respostas[nome] ?? null, error: null }),
    } as unknown as SupabaseClient;
    const banco = new BancoSupabase(cliente);

    expect(await banco.registrarPedido('c1', '2026-12-12', { limiteDia: 10, limiteMes: null })).toEqual({ permitido: false, bloqueio: 'dia', hoje: 10, mes: 12 });
    expect(await banco.registrarTentativaCodigo(['k1', 'k2'], new Date('2026-12-12T15:00:00Z'), { porMinuto: 1, porHora: 5 })).toEqual({
      permitido: false,
      motivo: 'minuto',
      esperarSegundos: 42,
    });
    expect(await banco.registrarEvento('evt_1')).toBe(true);
    expect(await banco.esperaDoBloqueio('h1', new Date('2026-12-12T15:00:00Z'))).toBe(30);
    expect(await banco.registrarFalha('h1', new Date('2026-12-12T15:00:00Z'), { maximo: 5, janelaSegundos: 900, bloqueioSegundos: 900 })).toBe(900);
    await banco.limparFalhas('h1');
    expect(await banco.lerUso('c1', '2026-12-12')).toEqual({ hoje: 1, mes: 2 });
    expect(chamadas).toEqual([
      ['registrar_pedido', { p_conta: 'c1', p_dia: '2026-12-12', p_limite_dia: 10, p_limite_mes: null }],
      ['registrar_codigo', { p_chaves: ['k1', 'k2'], p_agora: '2026-12-12T15:00:00.000Z', p_por_minuto: 1, p_por_hora: 5 }],
      ['registrar_evento', { p_id: 'evt_1' }],
      ['espera_login', { p_chave: 'h1', p_agora: '2026-12-12T15:00:00.000Z' }],
      ['registrar_falha_login', { p_chave: 'h1', p_agora: '2026-12-12T15:00:00.000Z', p_max: 5, p_janela_s: 900, p_bloqueio_s: 900 }],
      ['limpar_falhas_login', { p_chave: 'h1' }],
      ['ler_uso', { p_conta: 'c1', p_dia: '2026-12-12' }],
    ]);
  });
});
