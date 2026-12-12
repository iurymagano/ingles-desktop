/**
 * Tudo o que o servidor usa do app fica importado aqui, num lugar só: o contrato (src/shared) e os
 * módulos puros do tutor (src/main/tutor). Nada de Electron entra por este caminho, e nada é copiado:
 * o prompt, os esquemas e as validações são os mesmos do app.
 */
export * from '../../src/shared/api-servidor';
export type {
  ErroTutor,
  MensagemConversa,
  PedidoConversa,
  RespostaConversa,
  RespostaCorrecao,
  RespostaTutor,
  Resultado,
  ResultadoConversa,
  ResultadoCorrecao,
  ResultadoTutor,
  Tema,
} from '../../src/shared/tipos';

export { type DepsClaude, conversarComClaude, corrigirComClaude, perguntarAoClaude } from '../../src/main/tutor/cliente';
export { ERRO_ENTRADA, ERRO_ENTRADA_CORRECAO } from '../../src/main/tutor/erros';
export { normalizarEntrada } from '../../src/main/tutor/esquema';
export { normalizarPedidoConversa, normalizarTextoCorrecao } from '../../src/main/tutor/esquema-conversa';
export { conversarFalso, corrigirFalso, perguntarFalso } from '../../src/main/tutor/falso';
export { registrarSegredo, sanitizar } from '../../src/main/tutor/sanitizar';
