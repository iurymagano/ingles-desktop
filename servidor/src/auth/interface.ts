import type { Sessao } from '../app-compartilhado';

export interface UsuarioAuth {
  /** Id do usuário (mesmo id da conta). */
  id: string;
  email: string;
}

/**
 * Login por código de 6 dígitos enviado ao e-mail. A versão real usa o Supabase Auth; a em memória
 * (modo local e testes) aceita o código fixo 000000.
 * Falhas esperadas viram ErroApi (codigo_invalido, nao_autenticado, muitas_tentativas); o resto, Error comum.
 */
export interface Auth {
  enviarCodigo(email: string): Promise<void>;
  entrar(email: string, codigo: string): Promise<{ usuario: UsuarioAuth; sessao: Sessao }>;
  renovar(tokenRenovacao: string): Promise<{ usuario: UsuarioAuth; sessao: Sessao }>;
  /** Devolve o usuário do token de acesso, ou null se ele é inválido ou venceu. */
  validar(tokenAcesso: string): Promise<UsuarioAuth | null>;
  /** Invalida a sessão (o token de renovação deixa de valer). */
  sair(tokenAcesso: string): Promise<void>;
  /** Apaga o usuário e encerra todas as sessões dele. Usuário que já não existe: não faz nada. */
  excluirUsuario(id: string): Promise<void>;
}
