import Anthropic from '@anthropic-ai/sdk';
import {
  type DepsClaude,
  conversarComClaude,
  corrigirComClaude,
  perguntarAoClaude,
  registrarSegredo,
} from '../app-compartilhado';
import { type Log, limpar } from '../log';
import type { Tutor } from './interface';

const TIMEOUT_MS = 30_000;
const MAX_RETRIES = 1;

/**
 * Tutor real: os mesmos prompts, esquemas e validações do app (src/main/tutor), chamando a API da
 * Anthropic com a chave do servidor. A chave só existe aqui; não vai ao app, a log nem a resposta.
 */
export function criarTutorAnthropic(chave: string, log: Log): Tutor {
  registrarSegredo(chave);
  const cliente = new Anthropic({ apiKey: chave, timeout: TIMEOUT_MS, maxRetries: MAX_RETRIES });
  const deps = (modelo: string): DepsClaude => ({
    obterChave: () => chave,
    obterModelo: () => modelo,
    criarCliente: () => cliente,
    // O módulo do tutor só loga o motivo da falha, nunca o texto da pessoa.
    log: (linha) => log('aviso', 'tutor_falha', { detalhe: limpar(linha) }),
  });
  return {
    explicar: (texto, modelo) => perguntarAoClaude(texto, deps(modelo)),
    conversar: (pedido, modelo) => conversarComClaude(pedido, deps(modelo)),
    corrigir: (texto, modelo) => corrigirComClaude(texto, deps(modelo)),
  };
}
