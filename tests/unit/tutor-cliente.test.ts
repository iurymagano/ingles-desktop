import Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it, vi } from 'vitest';
import {
  MAX_RETRIES,
  MODELO_PADRAO,
  TIMEOUT_MS,
  type ClienteMensagens,
  aceitaEffort,
  clientePadrao,
  montarParametros,
  perguntarAoClaude,
} from '../../src/main/tutor/cliente';
import { mapearErro } from '../../src/main/tutor/erros';
import { esquecerSegredos, registrarSegredo, resumoSeguroDeErro, sanitizar } from '../../src/main/tutor/sanitizar';

// Montada em partes para não parecer uma chave real (o GitHub barra push com chave).
const CHAVE = ['sk', 'ant', 'teste', 'falsa', 'cliente', '0000'].join('-');

const jsonValido = JSON.stringify({
  entrada_idioma: 'en',
  frase_en: 'Nice to meet you.',
  traducao_pt: 'Prazer em conhecer você.',
  trechos: [{ en: 'Nice', pt: 'Legal' }],
  exemplos: [{ en: 'Nice to meet you too!', pt: 'Prazer também!' }],
});

function clienteQueResponde(texto: string, stop_reason: 'end_turn' | 'refusal' | 'max_tokens' = 'end_turn') {
  const create = vi.fn().mockResolvedValue({ content: [{ type: 'text', text: texto, citations: null }], stop_reason });
  const cliente: ClienteMensagens = { messages: { create } };
  return { cliente, create };
}

function deps(cliente: ClienteMensagens, extra: Partial<Parameters<typeof perguntarAoClaude>[1]> = {}) {
  const logs: string[] = [];
  return {
    logs,
    d: {
      obterChave: () => CHAVE,
      obterModelo: () => MODELO_PADRAO,
      criarCliente: () => cliente,
      log: (l: string) => logs.push(l),
      ...extra,
    },
  };
}

describe('perguntarAoClaude', () => {
  it('devolve a resposta validada e pede saída estruturada', async () => {
    const { cliente, create } = clienteQueResponde(jsonValido);
    const { d } = deps(cliente);
    const r = await perguntarAoClaude('Nice to meet you', d);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.resposta.traducao_pt).toBe('Prazer em conhecer você.');
    const params = create.mock.calls[0]?.[0];
    expect(params.model).toBe('claude-sonnet-5-5');
    expect(params.output_config.format.type).toBe('json_schema');
    expect(params.output_config.effort).toBe('low');
    expect(params.tool_choice).toBeUndefined();
    expect(params.thinking).toBeUndefined();
    expect(params.system).toContain('tutor de inglês');
    expect(params.messages[0].content).toContain('Nice to meet you');
  });

  it('sem chave: erro amigável e nenhuma chamada', async () => {
    const { cliente, create } = clienteQueResponde(jsonValido);
    const { d } = deps(cliente, { obterChave: () => null });
    const r = await perguntarAoClaude('hello', d);
    expect(!r.ok && r.erro.codigo).toBe('sem-chave');
    expect(create).not.toHaveBeenCalled();
  });

  it('entrada vazia ou enorme não chama a API', async () => {
    const { cliente, create } = clienteQueResponde(jsonValido);
    const { d } = deps(cliente);
    expect((await perguntarAoClaude('   ', d)).ok).toBe(false);
    expect((await perguntarAoClaude('x'.repeat(2000), d)).ok).toBe(false);
    expect(create).not.toHaveBeenCalled();
  });

  it.each([
    ['texto que não é JSON', 'desculpe, não consegui'],
    ['JSON fora do esquema', JSON.stringify({ frase_en: 'x' })],
    ['JSON com tipos errados', JSON.stringify({ entrada_idioma: 'en', frase_en: 1, traducao_pt: 2, trechos: 3, exemplos: 4 })],
  ])('resposta inválida (%s) vira erro amigável', async (_n, texto) => {
    const { cliente } = clienteQueResponde(texto);
    const { d, logs } = deps(cliente);
    const r = await perguntarAoClaude('hello', d);
    expect(!r.ok && r.erro.codigo).toBe('resposta-invalida');
    expect(!r.ok && r.erro.tentarDeNovo).toBe(true);
    expect(logs.join('\n')).not.toContain(texto.slice(0, 12) || 'x'.repeat(5000));
  });

  it('trata recusa e corte por max_tokens', async () => {
    const recusa = deps(clienteQueResponde('', 'refusal').cliente);
    expect((await perguntarAoClaude('hello', recusa.d))).toMatchObject({ ok: false, erro: { codigo: 'recusa' } });
    const corte = deps(clienteQueResponde(jsonValido, 'max_tokens').cliente);
    expect((await perguntarAoClaude('hello', corte.d))).toMatchObject({ ok: false, erro: { codigo: 'resposta-invalida' } });
  });

  it('erro do SDK com chave na mensagem: nada vaza no log nem na tela', async () => {
    const erro = Anthropic.APIError.generate(
      401,
      { type: 'error', error: { type: 'authentication_error', message: `invalid x-api-key ${CHAVE}` } },
      `401 {"error":{"message":"invalid x-api-key ${CHAVE}"}} Authorization: Bearer ${CHAVE}`,
      new Headers(),
    );
    const create = vi.fn().mockRejectedValue(erro);
    const { d, logs } = deps({ messages: { create } });
    const r = await perguntarAoClaude('hello', d);
    expect(!r.ok && r.erro.codigo).toBe('chave-invalida');
    const tudo = JSON.stringify(r) + logs.join('\n');
    expect(tudo).not.toContain(CHAVE);
    expect(tudo).not.toContain('sk-ant');
    expect(tudo).not.toContain('Bearer');
  });
});

describe('parâmetros e cliente', () => {
  it('só manda effort para a família 5', () => {
    expect(aceitaEffort('claude-sonnet-5-5')).toBe(true);
    expect(aceitaEffort('claude-opus-5-5')).toBe(true);
    expect(aceitaEffort('claude-haiku-4-5')).toBe(false);
    expect(aceitaEffort('claude-sonnet-4-6')).toBe(false);
    expect(montarParametros('claude-haiku-4-5', 'oi').output_config).not.toHaveProperty('effort');
  });

  it('o cliente usa timeout explícito e uma única nova tentativa', () => {
    const c = clientePadrao(CHAVE) as unknown as Anthropic;
    expect(c.timeout).toBe(TIMEOUT_MS);
    expect(c.maxRetries).toBe(MAX_RETRIES);
    expect(MAX_RETRIES).toBe(1);
  });
});

describe('mapearErro', () => {
  const http = (status: number) => Anthropic.APIError.generate(status, { type: 'error', error: { type: 'x', message: 'm' } }, `${status} m`, new Headers());

  it('traduz cada falha para uma mensagem em pt-BR', () => {
    expect(mapearErro(new Anthropic.APIConnectionTimeoutError({})).codigo).toBe('timeout');
    expect(mapearErro(new Anthropic.APIConnectionError({})).codigo).toBe('rede');
    expect(mapearErro(http(401)).codigo).toBe('chave-invalida');
    expect(mapearErro(http(403)).codigo).toBe('chave-invalida');
    expect(mapearErro(http(404)).codigo).toBe('modelo');
    expect(mapearErro(http(429))).toMatchObject({ codigo: 'limite', tentarDeNovo: true });
    expect(mapearErro(http(529)).codigo).toBe('limite');
    expect(mapearErro(http(500))).toMatchObject({ codigo: 'rede', tentarDeNovo: true });
    expect(mapearErro(new Error('boom'))).toMatchObject({ codigo: 'desconhecido', tentarDeNovo: true });
  });

  it('as mensagens são em português e sem detalhes técnicos', () => {
    for (const e of [http(401), http(429), new Anthropic.APIConnectionError({}), new Error('x')]) {
      const m = mapearErro(e).mensagem;
      expect(m).toMatch(/[a-zçãé]/);
      expect(m).not.toMatch(/\b(status|stack|undefined|Error)\b/);
    }
  });
});

describe('sanitizar', () => {
  it('mascara chaves, bearer e cabeçalhos', () => {
    const t = sanitizar(`erro com ${CHAVE} e Bearer abcdefghijklmnop e x-api-key: segredo1234 e ANTHROPIC_API_KEY=valor123`);
    expect(t).not.toContain('ABCDEFGHIJKLMNOP');
    expect(t).not.toContain('abcdefghijklmnop');
    expect(t).not.toContain('segredo1234');
    expect(t).not.toContain('valor123');
  });

  it('mascara segredos registrados em tempo de execução', () => {
    esquecerSegredos();
    registrarSegredo('minha-chave-curta');
    expect(sanitizar('falhou com minha-chave-curta aqui')).toBe('falhou com *** aqui');
    esquecerSegredos();
  });

  it('o resumo de erro HTTP não inclui a mensagem nem o corpo', () => {
    const e = Anthropic.APIError.generate(400, { type: 'error', error: { type: 'invalid_request_error', message: `corpo ${CHAVE}` } }, `400 corpo ${CHAVE}`, new Headers());
    const r = resumoSeguroDeErro(e);
    expect(r).toContain('status=400');
    expect(r).not.toContain('corpo');
    expect(r).not.toContain(CHAVE);
  });
});
