import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import type { z } from 'zod';
import type { PedidoConversa, Resultado, ResultadoConversa, ResultadoCorrecao, ResultadoTutor } from '../../shared/tipos';
import { ERRO_ENTRADA, ERRO_ENTRADA_CORRECAO, ERRO_RECUSA, ERRO_RESPOSTA, ERRO_SEM_CHAVE, mapearErro } from './erros';
import { EsquemaSaidaApi, normalizarEntrada, validarResposta } from './esquema';
import {
  EsquemaConversaApi,
  EsquemaCorrecaoApi,
  mensagensParaApi,
  normalizarPedidoConversa,
  normalizarTextoCorrecao,
  validarConversa,
  validarCorrecao,
} from './esquema-conversa';
import {
  PROMPT_CONVERSA,
  PROMPT_CORRECAO,
  PROMPT_SISTEMA,
  montarMensagemConversa,
  montarMensagemCorrecao,
  montarMensagemUsuario,
} from './prompt';
import { registrarSegredo, resumoSeguroDeErro } from './sanitizar';

export const MODELO_PADRAO = 'claude-sonnet-5-5';
export const TIMEOUT_MS = 30_000;
export const MAX_RETRIES = 1;
export const MAX_TOKENS = 4096;

/** O mínimo que usamos do cliente do SDK. Facilita trocar por um falso nos testes. */
export interface ClienteMensagens {
  messages: {
    create(params: Anthropic.MessageCreateParamsNonStreaming): PromiseLike<Pick<Anthropic.Message, 'content' | 'stop_reason'>>;
  };
}

export interface DepsClaude {
  obterChave(): string | null;
  obterModelo(): string;
  criarCliente?(chave: string): ClienteMensagens;
  log?(linha: string): void;
}

export function clientePadrao(chave: string): ClienteMensagens {
  return new Anthropic({ apiKey: chave, timeout: TIMEOUT_MS, maxRetries: MAX_RETRIES });
}

/** `effort` só existe nos modelos da família 5; nos outros o parâmetro é recusado. */
export function aceitaEffort(modelo: string): boolean {
  return /^claude-[a-z]+-5(?:-|$)/.test(modelo);
}

function parametros(modelo: string, system: string, mensagem: string, formato: z.ZodType): Anthropic.MessageCreateParamsNonStreaming {
  const params: Anthropic.MessageCreateParamsNonStreaming = {
    model: modelo,
    max_tokens: MAX_TOKENS,
    system,
    messages: [{ role: 'user', content: mensagem }],
    output_config: { format: zodOutputFormat(formato) },
  };
  if (aceitaEffort(modelo)) {
    params.output_config = { ...params.output_config, effort: 'low' };
  }
  return params;
}

export function montarParametros(modelo: string, entrada: string): Anthropic.MessageCreateParamsNonStreaming {
  return parametros(modelo, PROMPT_SISTEMA, montarMensagemUsuario(entrada), EsquemaSaidaApi);
}

export function montarParametrosConversa(modelo: string, p: PedidoConversa): Anthropic.MessageCreateParamsNonStreaming {
  return parametros(modelo, PROMPT_CONVERSA, montarMensagemConversa(p.tema, mensagensParaApi(p)), EsquemaConversaApi);
}

export function montarParametrosCorrecao(modelo: string, texto: string): Anthropic.MessageCreateParamsNonStreaming {
  return parametros(modelo, PROMPT_CORRECAO, montarMensagemCorrecao(texto), EsquemaCorrecaoApi);
}

function textoDaResposta(content: Pick<Anthropic.Message, 'content'>['content']): string {
  return content
    .filter((b): b is Anthropic.TextBlock => b.type === 'text')
    .map((b) => b.text)
    .join('')
    .trim();
}

/** Uma chamada ao Claude com saída estruturada: chave, erros amigáveis e validação local. */
async function chamar<T>(deps: DepsClaude, params: (modelo: string) => Anthropic.MessageCreateParamsNonStreaming, validar: (json: unknown) => T | null): Promise<Resultado<T>> {
  const log = deps.log ?? ((l: string) => console.error(l));
  const chave = deps.obterChave();
  if (!chave) return { ok: false, erro: ERRO_SEM_CHAVE };
  registrarSegredo(chave);

  const modelo = deps.obterModelo().trim() || MODELO_PADRAO;
  try {
    const cliente = (deps.criarCliente ?? clientePadrao)(chave);
    const resposta = await cliente.messages.create(params(modelo));

    if (resposta.stop_reason === 'refusal') return { ok: false, erro: ERRO_RECUSA };
    if (resposta.stop_reason === 'max_tokens') {
      log('[tutor] resposta cortada por max_tokens');
      return { ok: false, erro: ERRO_RESPOSTA };
    }

    const bruto = textoDaResposta(resposta.content);
    let json: unknown;
    try {
      json = JSON.parse(bruto);
    } catch {
      log('[tutor] a resposta não é JSON');
      return { ok: false, erro: ERRO_RESPOSTA };
    }
    const validada = validar(json);
    if (!validada) {
      log('[tutor] a resposta não passou na validação do esquema');
      return { ok: false, erro: ERRO_RESPOSTA };
    }
    return { ok: true, resposta: validada };
  } catch (erro) {
    log(`[tutor] falha: ${resumoSeguroDeErro(erro)}`);
    return { ok: false, erro: mapearErro(erro) };
  }
}

export async function perguntarAoClaude(entradaBruta: string, deps: DepsClaude): Promise<ResultadoTutor> {
  const entrada = normalizarEntrada(entradaBruta);
  if (!entrada) return { ok: false, erro: ERRO_ENTRADA };
  return chamar(deps, (m) => montarParametros(m, entrada), validarResposta);
}

/** Uma chamada por mensagem: devolve a fala do parceiro, a tradução e, se couber, a correção ou a ajuda. */
export async function conversarComClaude(pedidoBruto: unknown, deps: DepsClaude): Promise<ResultadoConversa> {
  const pedido = normalizarPedidoConversa(pedidoBruto);
  if (!pedido) return { ok: false, erro: ERRO_ENTRADA };
  return chamar(deps, (m) => montarParametrosConversa(m, pedido), validarConversa);
}

export async function corrigirComClaude(textoBruto: string, deps: DepsClaude): Promise<ResultadoCorrecao> {
  const texto = normalizarTextoCorrecao(textoBruto);
  if (!texto) return { ok: false, erro: ERRO_ENTRADA_CORRECAO };
  return chamar(deps, (m) => montarParametrosCorrecao(m, texto), validarCorrecao);
}
