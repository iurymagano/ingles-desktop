import { describe, expect, it } from 'vitest';
import { ErroConfig, lerConfigProducao } from '../src/config';
import { criarDependenciasProducao } from '../src/fabrica';

const ENV = {
  ANTHROPIC_API_KEY: 'sk-ant-nao-e-chave-real',
  SUPABASE_URL: 'http://127.0.0.1:1',
  SUPABASE_SERVICE_ROLE_KEY: 'chave-de-servico-de-teste',
  SUPABASE_ANON_KEY: 'chave-anonima-de-teste',
  STRIPE_SECRET_KEY: 'sk_test_nao_e_chave_real',
  STRIPE_WEBHOOK_SECRET: 'whsec_segredo_de_teste',
  STRIPE_PRODUTO_PRO: 'prod_pro_de_teste',
  STRIPE_PRODUTO_FLUENTE: 'prod_fluente_de_teste',
  URL_PUBLICA: 'https://ingles.exemplo.test/',
  ANTIABUSO_SEGREDO: 'segredo-antiabuso-de-teste',
};

describe('config de produção', () => {
  it('lê todas as variáveis, inclusive o segredo anti-abuso, e tira a barra da URL', () => {
    expect(lerConfigProducao(ENV)).toMatchObject({
      modo: 'producao',
      urlPublica: 'https://ingles.exemplo.test',
      antiabusoSegredo: 'segredo-antiabuso-de-teste',
    });
  });

  it('só confia nos cabeçalhos de IP quando roda na Vercel (VERCEL=1)', () => {
    expect(lerConfigProducao(ENV).confiarEmCabecalhosDeIp).toBe(false);
    expect(lerConfigProducao({ ...ENV, VERCEL: '1' }).confiarEmCabecalhosDeIp).toBe(true);
    expect(lerConfigProducao({ ...ENV, VERCEL: '0' }).confiarEmCabecalhosDeIp).toBe(false);
  });

  it('sem ANTIABUSO_SEGREDO, não sobe: o erro cita só o NOME da variável', () => {
    const { ANTIABUSO_SEGREDO: _fora, ...semSegredo } = ENV;
    const erro = (() => {
      try {
        lerConfigProducao(semSegredo);
      } catch (e) {
        return e;
      }
      return null;
    })();
    expect(erro).toBeInstanceOf(ErroConfig);
    expect((erro as ErroConfig).faltando).toEqual(['ANTIABUSO_SEGREDO']);
    expect((erro as ErroConfig).message).not.toContain('chave-de-servico-de-teste');
  });

  it('valor em branco conta como ausente', () => {
    expect(() => lerConfigProducao({ ...ENV, ANTIABUSO_SEGREDO: '   ' })).toThrow(ErroConfig);
  });

  it('o hash anti-abuso usa o segredo próprio, nunca a chave de serviço do Supabase', () => {
    const deps = criarDependenciasProducao(ENV, () => undefined);
    expect(deps.segredoHash).toBe('segredo-antiabuso-de-teste');
    expect(deps.segredoHash).not.toBe(ENV.SUPABASE_SERVICE_ROLE_KEY);
  });
});
