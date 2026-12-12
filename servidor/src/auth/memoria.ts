import { randomUUID } from 'node:crypto';
import type { Sessao } from '../app-compartilhado';
import { ErroApi, MENSAGENS } from '../erros';
import type { Auth, UsuarioAuth } from './interface';

export const CODIGO_LOCAL = '000000';
export const VALIDADE_TOKEN_MS = 60 * 60 * 1000;

interface SessaoGuardada {
  usuario: UsuarioAuth;
  tokenAcesso: string;
  expiraEm: number;
}

/** Login do modo local e dos testes: o código é sempre 000000, e as sessões vivem na memória do processo. */
export class AuthMemoria implements Auth {
  private readonly usuarios = new Map<string, UsuarioAuth>(); // por e-mail
  private readonly porAcesso = new Map<string, string>(); // tokenAcesso -> tokenRenovacao
  private readonly sessoes = new Map<string, SessaoGuardada>(); // por tokenRenovacao
  /** E-mails para os quais pedimos código (só para os testes conferirem). */
  readonly codigosEnviados: string[] = [];

  constructor(private readonly agora: () => Date = () => new Date()) {}

  async enviarCodigo(email: string): Promise<void> {
    this.codigosEnviados.push(email);
  }

  private abrirSessao(usuario: UsuarioAuth, tokenRenovacao = `renovacao-${randomUUID()}`): Sessao {
    const anterior = this.sessoes.get(tokenRenovacao);
    if (anterior) this.porAcesso.delete(anterior.tokenAcesso);
    const tokenAcesso = `acesso-${randomUUID()}`;
    const expiraEm = this.agora().getTime() + VALIDADE_TOKEN_MS;
    this.sessoes.set(tokenRenovacao, { usuario, tokenAcesso, expiraEm });
    this.porAcesso.set(tokenAcesso, tokenRenovacao);
    return { tokenAcesso, tokenRenovacao, expiraEm: new Date(expiraEm).toISOString() };
  }

  async entrar(email: string, codigo: string): Promise<{ usuario: UsuarioAuth; sessao: Sessao }> {
    if (codigo !== CODIGO_LOCAL) throw new ErroApi('codigo_invalido', MENSAGENS.codigoInvalido);
    let usuario = this.usuarios.get(email);
    if (!usuario) {
      usuario = { id: randomUUID(), email };
      this.usuarios.set(email, usuario);
    }
    return { usuario, sessao: this.abrirSessao(usuario) };
  }

  async renovar(tokenRenovacao: string): Promise<{ usuario: UsuarioAuth; sessao: Sessao }> {
    const guardada = this.sessoes.get(tokenRenovacao);
    if (!guardada) throw new ErroApi('nao_autenticado', MENSAGENS.naoAutenticado);
    return { usuario: guardada.usuario, sessao: this.abrirSessao(guardada.usuario, tokenRenovacao) };
  }

  async validar(tokenAcesso: string): Promise<UsuarioAuth | null> {
    const renovacao = this.porAcesso.get(tokenAcesso);
    const guardada = renovacao ? this.sessoes.get(renovacao) : undefined;
    if (!guardada || guardada.expiraEm <= this.agora().getTime()) return null;
    return guardada.usuario;
  }

  async excluirUsuario(id: string): Promise<void> {
    for (const [email, usuario] of this.usuarios) if (usuario.id === id) this.usuarios.delete(email);
    for (const [renovacao, guardada] of this.sessoes) {
      if (guardada.usuario.id !== id) continue;
      this.porAcesso.delete(guardada.tokenAcesso);
      this.sessoes.delete(renovacao);
    }
  }

  async sair(tokenAcesso: string): Promise<void> {
    const renovacao = this.porAcesso.get(tokenAcesso);
    if (!renovacao) return;
    this.sessoes.delete(renovacao);
    this.porAcesso.delete(tokenAcesso);
  }
}
