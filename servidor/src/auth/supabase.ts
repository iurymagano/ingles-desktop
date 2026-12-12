import type { AuthError, SupabaseClient } from '@supabase/supabase-js';
import type { Sessao } from '../app-compartilhado';
import { ErroApi, MENSAGENS } from '../erros';
import type { Auth, UsuarioAuth } from './interface';

/** Falha do Auth por causa do pedido (código errado, token vencido...), e não do serviço fora do ar. */
function ehErroDoPedido(erro: AuthError): boolean {
  return typeof erro.status === 'number' && erro.status >= 400 && erro.status < 500 && erro.status !== 429;
}

function semDados(contexto: string, erro: AuthError): Error {
  // Só o contexto e o código: a mensagem do Auth pode citar o e-mail.
  return new Error(`auth: ${contexto} falhou (${erro.code ?? erro.status ?? erro.name})`);
}

function sessaoDe(s: { access_token: string; refresh_token: string; expires_at?: number; expires_in: number }): Sessao {
  const expiraEmMs = (s.expires_at ?? Math.floor(Date.now() / 1000) + s.expires_in) * 1000;
  return { tokenAcesso: s.access_token, tokenRenovacao: s.refresh_token, expiraEm: new Date(expiraEmMs).toISOString() };
}

function usuarioDe(u: { id: string; email?: string | undefined } | null | undefined): UsuarioAuth {
  if (!u?.email) throw new Error('auth: usuário sem e-mail');
  return { id: u.id, email: u.email.toLowerCase() };
}

/**
 * Login real: Supabase Auth, por código de 6 dígitos no e-mail (OTP), sem senha.
 * `admin` usa a chave service_role (conferir token, encerrar sessão); `criarAnonimo` devolve um
 * cliente novo com a chave anon para cada operação, sem guardar sessão entre chamadas, porque no
 * servidor uma sessão guardada seria compartilhada entre pessoas diferentes.
 */
export class AuthSupabase implements Auth {
  constructor(
    private readonly admin: SupabaseClient,
    private readonly criarAnonimo: () => SupabaseClient,
  ) {}

  async enviarCodigo(email: string): Promise<void> {
    const { error } = await this.criarAnonimo().auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
    if (!error) return;
    if (error.status === 429) throw new ErroApi('muitas_tentativas', MENSAGENS.muitosCodigosMinuto, { esperarSegundos: 60 });
    throw semDados('enviar código', error);
  }

  async entrar(email: string, codigo: string): Promise<{ usuario: UsuarioAuth; sessao: Sessao }> {
    const { data, error } = await this.criarAnonimo().auth.verifyOtp({ email, token: codigo, type: 'email' });
    if (error) {
      if (error.status === 429) throw new ErroApi('muitas_tentativas', MENSAGENS.muitosCodigosMinuto, { esperarSegundos: 60 });
      if (ehErroDoPedido(error)) throw new ErroApi('codigo_invalido', MENSAGENS.codigoInvalido);
      throw semDados('verificar código', error);
    }
    if (!data.session) throw new ErroApi('codigo_invalido', MENSAGENS.codigoInvalido);
    return { usuario: usuarioDe(data.user ?? data.session.user), sessao: sessaoDe(data.session) };
  }

  async renovar(tokenRenovacao: string): Promise<{ usuario: UsuarioAuth; sessao: Sessao }> {
    const { data, error } = await this.criarAnonimo().auth.refreshSession({ refresh_token: tokenRenovacao });
    if (error) {
      if (ehErroDoPedido(error)) throw new ErroApi('nao_autenticado', MENSAGENS.naoAutenticado);
      throw semDados('renovar sessão', error);
    }
    if (!data.session) throw new ErroApi('nao_autenticado', MENSAGENS.naoAutenticado);
    return { usuario: usuarioDe(data.user ?? data.session.user), sessao: sessaoDe(data.session) };
  }

  async validar(tokenAcesso: string): Promise<UsuarioAuth | null> {
    const { data, error } = await this.admin.auth.getUser(tokenAcesso);
    if (error) {
      if (ehErroDoPedido(error) || error.name === 'AuthSessionMissingError') return null;
      throw semDados('conferir token', error);
    }
    return data.user ? usuarioDe(data.user) : null;
  }

  /** Apaga o usuário de verdade (não só marca): o e-mail some do Auth e as tabelas da conta saem em cascata. */
  async excluirUsuario(id: string): Promise<void> {
    const { error } = await this.admin.auth.admin.deleteUser(id, false);
    // 404: o usuário já não existe (um pedido anterior apagou e falhou depois); o resultado é o mesmo.
    if (error && error.status !== 404) throw semDados('excluir usuário', error);
  }

  async sair(tokenAcesso: string): Promise<void> {
    const { error } = await this.admin.auth.admin.signOut(tokenAcesso, 'local');
    if (error && !ehErroDoPedido(error)) throw semDados('encerrar sessão', error);
  }
}
