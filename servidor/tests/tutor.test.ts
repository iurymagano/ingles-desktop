import { describe, expect, it } from 'vitest';
import type { ErroServidor, ErroTutor, Resultado } from '../src/app-compartilhado';
import { tutorFalso } from '../src/ia/falsa';
import type { Tutor } from '../src/ia/interface';
import { assinar, chamar, conta, entrar, json, montar } from './ajudas';

const FRASE = { texto: 'I am working here since two years.' };

function tutorQueAnota(modelos: string[], falhar?: () => ErroTutor | null): Tutor {
  const decidir = <T>(feito: () => Promise<Resultado<T>>, modelo: string): Promise<Resultado<T>> => {
    modelos.push(modelo);
    const erro = falhar?.();
    return erro ? Promise.resolve({ ok: false, erro }) : feito();
  };
  return {
    explicar: (texto, modelo) => decidir(() => tutorFalso.explicar(texto, modelo), modelo),
    conversar: (pedido, modelo) => decidir(() => tutorFalso.conversar(pedido, modelo), modelo),
    corrigir: (texto, modelo) => decidir(() => tutorFalso.corrigir(texto, modelo), modelo),
  };
}

describe('modelo escolhido pelo servidor', () => {
  it('Grátis e Pro usam o econômico (IA_MODELO_ECONOMICO)', async () => {
    const modelos: string[] = [];
    const t = montar({ tutor: tutorQueAnota(modelos), env: { IA_MODELO_ECONOMICO: 'modelo-barato', IA_MODELO_AVANCADO: 'modelo-forte' } });
    const { sessao } = await entrar(t.app);
    await chamar(t.app, 'POST', '/v1/tutor/explicar', { token: sessao.tokenAcesso, corpo: FRASE });
    await assinar(t, sessao.tokenAcesso, 'pro');
    await chamar(t.app, 'POST', '/v1/tutor/explicar', { token: sessao.tokenAcesso, corpo: FRASE });
    expect(modelos).toEqual(['modelo-barato', 'modelo-barato']);
  });

  it('Fluente: o 600º pedido do mês ainda usa o avançado e o 601º já usa o econômico', async () => {
    const modelos: string[] = [];
    const t = montar({ tutor: tutorQueAnota(modelos), env: { IA_MODELO_ECONOMICO: 'modelo-barato', IA_MODELO_AVANCADO: 'modelo-forte' } });
    const { usuario, sessao } = await t.auth.entrar('pessoa@exemplo.com', '000000');
    const token = sessao.tokenAcesso;
    await t.banco.garantirConta(usuario.id, usuario.email);
    await assinar(t, token, 'fluente');
    expect((await conta(t.app, token)).tutorAvancado).toBe(true);

    for (let i = 0; i < 598; i++) await t.banco.registrarPedido(usuario.id, '2026-12-12', { limiteDia: null, limiteMes: null });
    await chamar(t.app, 'POST', '/v1/tutor/explicar', { token, corpo: FRASE }); // 599º
    await chamar(t.app, 'POST', '/v1/tutor/explicar', { token, corpo: FRASE }); // 600º
    expect((await conta(t.app, token)).tutorAvancado).toBe(false);
    await chamar(t.app, 'POST', '/v1/tutor/explicar', { token, corpo: FRASE }); // 601º
    expect(modelos).toEqual(['modelo-forte', 'modelo-forte', 'modelo-barato']);
  });

  it('sem variáveis de ambiente, usa os modelos padrão', async () => {
    const modelos: string[] = [];
    const t = montar({ tutor: tutorQueAnota(modelos), env: {} });
    const { sessao } = await entrar(t.app);
    await chamar(t.app, 'POST', '/v1/tutor/explicar', { token: sessao.tokenAcesso, corpo: FRASE });
    expect(modelos).toEqual(['claude-haiku-5-5']);
  });
});

describe('erros da IA', () => {
  const casos: Array<[ErroTutor['codigo'], number, string]> = [
    ['rede', 502, 'erro_ia'],
    ['timeout', 502, 'erro_ia'],
    ['limite', 502, 'erro_ia'],
    ['recusa', 502, 'erro_ia'],
    ['resposta-invalida', 502, 'erro_ia'],
    ['sem-chave', 503, 'indisponivel'],
    ['chave-invalida', 503, 'indisponivel'],
    ['modelo', 503, 'indisponivel'],
  ];
  it.each(casos)('%s dá %i %s, em português, sem contar o pedido', async (codigo, status, codigoApi) => {
    // Só a recusa repassa a mensagem do tutor (que é fixa e em português); nos demais, o detalhe interno nunca sai.
    const mensagem = codigo === 'recusa' ? 'Não consegui explicar essa frase.' : 'detalhe interno com sk-ant-123456789';
    const t = montar({ tutor: tutorQueAnota([], () => ({ codigo, mensagem, tentarDeNovo: true })) });
    const { sessao } = await entrar(t.app);
    const r = await chamar(t.app, 'POST', '/v1/tutor/explicar', { token: sessao.tokenAcesso, corpo: FRASE });
    expect(r.status).toBe(status);
    const erro = await json<ErroServidor>(r);
    expect(erro.erro.codigo).toBe(codigoApi);
    expect(erro.erro.mensagem).toContain('não foi contado');
    expect(JSON.stringify(erro)).not.toContain('sk-ant');
    expect((await conta(t.app, sessao.tokenAcesso)).uso.hoje).toBe(0);
  });

  it('uma exceção inesperada do tutor também não conta e vira 502', async () => {
    const t = montar({
      tutor: {
        ...tutorFalso,
        explicar: async () => {
          throw new Error('algo quebrou com o texto: Minha frase particular');
        },
      },
    });
    const { sessao } = await entrar(t.app);
    const r = await chamar(t.app, 'POST', '/v1/tutor/explicar', { token: sessao.tokenAcesso, corpo: FRASE });
    expect(r.status).toBe(502);
    expect((await conta(t.app, sessao.tokenAcesso)).uso.hoje).toBe(0);
  });

  it('falha ao devolver o pedido contado não derruba a resposta de erro', async () => {
    const t = montar({ tutor: tutorQueAnota([], () => ({ codigo: 'rede', mensagem: '', tentarDeNovo: true })) });
    t.banco.devolverPedido = async () => {
      throw new Error('banco fora');
    };
    const { sessao } = await entrar(t.app);
    const r = await chamar(t.app, 'POST', '/v1/tutor/explicar', { token: sessao.tokenAcesso, corpo: FRASE });
    expect(r.status).toBe(502);
  });
});
