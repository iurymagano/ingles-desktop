import { describe, expect, it, vi } from 'vitest';
import {
  type ClienteMensagens,
  MODELO_PADRAO,
  conversarComClaude,
  corrigirComClaude,
  montarParametrosConversa,
  montarParametrosCorrecao,
} from '../../src/main/tutor/cliente';
import { conversarFalso, corrigirFalso, perguntarFalso } from '../../src/main/tutor/falso';
import {
  MAX_MENSAGENS_HISTORICO,
  mensagensParaApi,
  normalizarPedidoConversa,
  normalizarTextoCorrecao,
  validarConversa,
  validarCorrecao,
} from '../../src/main/tutor/esquema-conversa';
import { PROMPT_CONVERSA, PROMPT_SISTEMA, montarMensagemConversa, montarMensagemCorrecao } from '../../src/main/tutor/prompt';
import { validarResposta } from '../../src/main/tutor/esquema';

const CHAVE = ['sk', 'ant', 'teste', 'falsa', 'conversa', '0000'].join('-');

const pedido = (mensagem: string, historico: Array<{ papel: 'aluno' | 'parceiro'; texto: string }> = []) => ({
  tema: 'restaurante',
  historico,
  mensagem,
});

function clienteQueResponde(texto: string) {
  const create = vi.fn().mockResolvedValue({ content: [{ type: 'text', text: texto, citations: null }], stop_reason: 'end_turn' });
  const cliente: ClienteMensagens = { messages: { create } };
  return { create, d: { obterChave: () => CHAVE, obterModelo: () => MODELO_PADRAO, criarCliente: () => cliente, log: () => {} } };
}

describe('validarConversa', () => {
  const base = { parceiro_en: 'Nice! What do you do?', parceiro_pt: 'Legal! O que você faz?' };

  it('aceita só a fala do parceiro', () => {
    expect(validarConversa(base)).toEqual(base);
  });

  it('aceita correção e ajuda, limpando campos opcionais vazios dos trechos', () => {
    const r = validarConversa({
      ...base,
      correcao: { frase_en: 'I went there.', porque_pt: 'Passado.' },
    });
    expect(r?.correcao?.frase_en).toBe('I went there.');
    const a = validarConversa({
      ...base,
      ajuda: {
        frase_en: "I'm exhausted.",
        traducao_pt: 'Estou exausto.',
        trechos: [{ en: 'exhausted', pt: 'exausto', silaba_forte: 'ex-HAUST-ed', dica_br: ' ' }],
      },
    });
    expect(a?.ajuda?.trechos[0]).toEqual({ en: 'exhausted', pt: 'exausto', silaba_forte: 'ex-HAUST-ed' });
  });

  it('descarta a correção malformada sem perder a fala do parceiro', () => {
    const r = validarConversa({ ...base, correcao: { frase_en: '' } });
    expect(r).toEqual(base);
  });

  it('nunca devolve correção e ajuda juntas: a ajuda prevalece', () => {
    const r = validarConversa({
      ...base,
      correcao: { frase_en: 'I went.', porque_pt: 'Passado.' },
      ajuda: { frase_en: 'I am tired.', traducao_pt: 'Estou cansado.', trechos: [{ en: 'tired', pt: 'cansado' }] },
    });
    expect(r?.ajuda).toBeDefined();
    expect(r?.correcao).toBeUndefined();
  });

  it('rejeita sem a fala do parceiro ou com lixo', () => {
    expect(validarConversa({ parceiro_en: 'Hi' })).toBeNull();
    expect(validarConversa(null)).toBeNull();
    expect(validarConversa('texto')).toBeNull();
  });
});

describe('normalizarPedidoConversa e histórico', () => {
  it('valida tema, papéis e limpa espaços', () => {
    const p = normalizarPedidoConversa(pedido('  hello   there ', [{ papel: 'parceiro', texto: ' Hi!  ' }]));
    expect(p?.mensagem).toBe('hello there');
    expect(p?.historico).toEqual([{ papel: 'parceiro', texto: 'Hi!' }]);
    expect(normalizarPedidoConversa({ ...pedido('oi'), tema: 'esportes' })).toBeNull();
    expect(normalizarPedidoConversa(pedido('oi', [{ papel: 'robo' as never, texto: 'x' }]))).toBeNull();
    expect(normalizarPedidoConversa(null)).toBeNull();
  });

  it('só as últimas 12 mensagens vão para a API, já com a nova', () => {
    const historico = Array.from({ length: 20 }, (_, i) => ({ papel: i % 2 ? ('aluno' as const) : ('parceiro' as const), texto: `m${i}` }));
    const p = normalizarPedidoConversa(pedido('ultima', historico));
    expect(p).not.toBeNull();
    const msgs = mensagensParaApi(p!);
    expect(msgs).toHaveLength(MAX_MENSAGENS_HISTORICO);
    expect(msgs.at(-1)).toEqual({ papel: 'aluno', texto: 'ultima' });
    expect(msgs[0]?.texto).toBe('m9');
  });
});

describe('prompts', () => {
  it('conversa: limite de 2 frases, nível intermediário, ajuda e correção', () => {
    expect(PROMPT_CONVERSA).toContain('NO MÁXIMO 2 frases');
    expect(PROMPT_CONVERSA).toContain('intermediário');
    expect(PROMPT_CONVERSA).toContain('"correcao"');
    expect(PROMPT_CONVERSA).toContain('"ajuda"');
    // O porquê da correção marca os termos em inglês com **termo** (a tela os mostra em negrito).
    expect(PROMPT_CONVERSA).toContain('**have been working**');
  });

  it('a mensagem de conversa leva tema e a transcrição; abre a conversa quando vazia', () => {
    const m = montarMensagemConversa('viagem', [
      { papel: 'parceiro', texto: 'Where to?' },
      { papel: 'aluno', texto: 'Paris' },
    ]);
    expect(m).toContain('viagem');
    expect(m).toContain('Parceiro: Where to?');
    expect(m).toContain('Aluno: Paris');
    expect(m).toContain('Responda à última mensagem do Aluno');
    expect(montarMensagemConversa('livre', [])).toContain('Abra a conversa');
  });

  it('o prompt de pronúncia pede sílaba forte e dica só quando houver armadilha', () => {
    expect(PROMPT_SISTEMA).toContain('silaba_forte');
    expect(PROMPT_SISTEMA).toContain('dica_br');
  });

  it('a mensagem de correção envolve o texto', () => {
    expect(montarMensagemCorrecao('I goed')).toContain('I goed');
  });
});

describe('conversarComClaude', () => {
  it('faz UMA chamada estruturada por mensagem e só com as últimas 12', async () => {
    const { create, d } = clienteQueResponde(JSON.stringify({ parceiro_en: 'Great!', parceiro_pt: 'Ótimo!' }));
    const historico = Array.from({ length: 30 }, (_, i) => ({ papel: i % 2 ? ('aluno' as const) : ('parceiro' as const), texto: `fala ${i}` }));
    const r = await conversarComClaude(pedido('I want pasta', historico), d);
    expect(r.ok).toBe(true);
    expect(create).toHaveBeenCalledTimes(1);
    const params = create.mock.calls[0]?.[0];
    expect(params.output_config.format.type).toBe('json_schema');
    expect(params.system).toBe(PROMPT_CONVERSA);
    expect(params.messages[0].content).toContain('I want pasta');
    expect(params.messages[0].content).not.toContain('fala 0\n');
    expect(params.messages[0].content).toContain('fala 29');
  });

  it('pedido inválido não chama a API', async () => {
    const { create, d } = clienteQueResponde('{}');
    const r = await conversarComClaude({ tema: 'x' }, d);
    expect(r.ok).toBe(false);
    expect(create).not.toHaveBeenCalled();
  });

  it('resposta fora do formato vira erro amigável', async () => {
    const { d } = clienteQueResponde(JSON.stringify({ parceiro_en: 'Hi' }));
    const r = await conversarComClaude(pedido('hi'), d);
    expect(r.ok).toBe(false);
  });

  it('sem chave devolve o erro de chave', async () => {
    const { d } = clienteQueResponde('{}');
    const r = await conversarComClaude(pedido('hi'), { ...d, obterChave: () => null });
    expect(r).toMatchObject({ ok: false, erro: { codigo: 'sem-chave' } });
  });

  it('parâmetros: o schema da conversa tem os campos opcionais', () => {
    const p = montarParametrosConversa(MODELO_PADRAO, normalizarPedidoConversa(pedido('hi'))!);
    const schema = JSON.stringify(p.output_config?.format);
    expect(schema).toContain('parceiro_en');
    expect(schema).toContain('correcao');
    expect(schema).toContain('ajuda');
  });
});

describe('corrigir', () => {
  it('valida a correção', () => {
    const r = validarCorrecao({
      texto_corrigido: 'I went home.',
      mudancas: [{ antes: 'go', depois: 'went', porque_pt: 'Passado.' }],
    });
    expect(r?.mudancas).toHaveLength(1);
    expect(validarCorrecao({ texto_corrigido: '', mudancas: [] })).toBeNull();
    expect(validarCorrecao({ texto_corrigido: 'ok' })).toBeNull();
  });

  it('texto vazio ou grande demais não vai para a API', async () => {
    expect(normalizarTextoCorrecao('   ')).toBeNull();
    expect(normalizarTextoCorrecao('a'.repeat(1001))).toBeNull();
    expect(normalizarTextoCorrecao('a\r\n\r\n\r\n\r\nb')).toBe('a\n\nb');
    const { create, d } = clienteQueResponde('{}');
    expect((await corrigirComClaude('  ', d)).ok).toBe(false);
    expect(create).not.toHaveBeenCalled();
  });

  it('uma chamada, com o texto na mensagem', async () => {
    const { create, d } = clienteQueResponde(JSON.stringify({ texto_corrigido: 'I went.', mudancas: [] }));
    const r = await corrigirComClaude('I goed', d);
    expect(r).toMatchObject({ ok: true, resposta: { texto_corrigido: 'I went.' } });
    expect(create).toHaveBeenCalledTimes(1);
    expect(montarParametrosCorrecao(MODELO_PADRAO, 'I goed').messages[0]?.content).toContain('I goed');
  });
});

describe('tutor falso', () => {
  it('abre a conversa por tema', async () => {
    const r = await conversarFalso(pedido(''));
    expect(r.ok && r.resposta.parceiro_en).toContain('order');
  });

  it('inglês com erro devolve correção, sem ajuda', async () => {
    const r = await conversarFalso(pedido('I am working here since two years.'));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.resposta.correcao?.frase_en).toBe("I've been working here for two years.");
      expect(r.resposta.ajuda).toBeUndefined();
    }
  });

  it('português devolve ajuda com trechos e pronúncia, sem correção', async () => {
    const r = await conversarFalso(pedido('Como eu digo que estou cansado?'));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.resposta.correcao).toBeUndefined();
      expect(r.resposta.ajuda?.trechos.length).toBeGreaterThan(1);
      expect(r.resposta.ajuda?.trechos.some((t) => t.silaba_forte)).toBe(true);
    }
  });

  it('inglês correto: só a fala do parceiro', async () => {
    const r = await conversarFalso(pedido('I would like a pizza, please.'));
    expect(r.ok && r.resposta.correcao).toBeFalsy();
    expect(r.ok && r.resposta.ajuda).toBeFalsy();
  });

  it('corrigir: caso fixo, texto certo e erro simulado', async () => {
    const r = await corrigirFalso('I am working here since two years.');
    expect(r.ok && r.resposta.mudancas).toHaveLength(2);
    const igual = await corrigirFalso('This is fine.');
    expect(igual).toMatchObject({ ok: true, resposta: { texto_corrigido: 'This is fine.', mudancas: [] } });
    expect((await corrigirFalso('!erro-rede')).ok).toBe(false);
    expect((await corrigirFalso('')).ok).toBe(false);
  });

  it('as dicas de pronúncia saem no tutor falso e passam no esquema', async () => {
    const r = await perguntarFalso('How do you respond?');
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.resposta.trechos.every((t) => typeof t.silaba_forte === 'string')).toBe(true);
      expect(validarResposta(r.resposta)).not.toBeNull();
    }
  });
});
