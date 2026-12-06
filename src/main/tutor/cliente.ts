import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import type { ResultadoTutor } from '../../shared/tipos';
import { ERRO_ENTRADA, ERRO_RECUSA, ERRO_RESPOSTA, ERRO_SEM_CHAVE, mapearErro } from './erros';
import { EsquemaSaidaApi, normalizarEntrada, validarResposta } from './esquema';
import { PROMPT_SISTEMA, montarMensagemUsuario } from './prompt';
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

export function montarParametros(modelo: string, entrada: string): Anthropic.MessageCreateParamsNonStreaming {
  const params: Anthropic.MessageCreateParamsNonStreaming = {
    model: modelo,
    max_tokens: MAX_TOKENS,
    system: PROMPT_SISTEMA,
    messages: [{ role: 'user', content: montarMensagemUsuario(entrada) }],
    output_config: { format: zodOutputFormat(EsquemaSaidaApi) },
  };
  if (aceitaEffort(modelo)) {
    params.output_config = { ...params.output_config, effort: 'low' };
  }
  return params;
}

function textoDaResposta(content: Pick<Anthropic.Message, 'content'>['content']): string {
  return content
    .filter((b): b is Anthropic.TextBlock => b.type === 'text')
    .map((b) => b.text)
    .join('')
    .trim();
}

export async function perguntarAoClaude(entradaBruta: string, deps: DepsClaude): Promise<ResultadoTutor> {
  const log = deps.log ?? ((l: string) => console.error(l));
  const entrada = normalizarEntrada(entradaBruta);
  if (!entrada) return { ok: false, erro: ERRO_ENTRADA };

  const chave = deps.obterChave();
  if (!chave) return { ok: false, erro: ERRO_SEM_CHAVE };
  registrarSegredo(chave);

  const modelo = deps.obterModelo().trim() || MODELO_PADRAO;
  try {
    const cliente = (deps.criarCliente ?? clientePadrao)(chave);
    const resposta = await cliente.messages.create(montarParametros(modelo, entrada));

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
    const validada = validarResposta(json);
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
