// A conta do app: login por código, sessão no cofre, renovação do token, plano e uso, assinatura.
// Só o processo principal vê os tokens. As telas recebem o EstadoConta, que não carrega segredo.
import type { Ciclo, Conta, PlanoPago, Sessao, Uso } from '../../shared/api-servidor';
import type { CodigoErroConta, ErroConta, EstadoConta, LimiteAtingido, ResultadoConta } from '../../shared/conta';
import type { SessaoGuardada } from '../config';
import { registrarSegredo, resumoSeguroDeErro } from '../tutor/sanitizar';
import { ESPERA_PADRAO_S, type ClienteServidorLike, type FalhaServidor, type Retorno } from './cliente';
import { urlPermitida } from './url';

/** Renova o token quando faltar menos que isto para vencer. */
export const MARGEM_RENOVACAO_MS = 120_000;
/** Depois de abrir a página de pagamento, a conta é relida ao voltar o foco por até este tempo. */
export const ESPERA_PAGAMENTO_MS = 30 * 60_000;

/** Falhas que não vêm do servidor: a pessoa não entrou ou a sessão acabou. */
export type FalhaLocal = { tipo: 'sem-sessao' } | { tipo: 'sessao-vencida' };
export type Falha = FalhaServidor | FalhaLocal;
export type RetornoConta<T> = { ok: true; valor: T } | { ok: false; falha: Falha };

/** Onde a sessão fica guardada (no app: o cofre, via ConfigMain). */
export interface ArmazemSessao {
  ler(): SessaoGuardada | null;
  /** false = sem cofre: a sessão vale só até fechar o app. */
  guardar(sessao: SessaoGuardada): boolean;
  apagar(): void;
}

export interface DepsServicoConta {
  cliente: ClienteServidorLike;
  armazem: ArmazemSessao;
  /** true se a pessoa tem chave própria do Claude (variável de ambiente ou cofre): o tutor não passa pelo servidor. */
  temChavePropria(): boolean;
  /** Abre a página de pagamento no navegador (shell.openExternal). */
  abrirExterno(url: string): Promise<void> | void;
  /** Aceita http://localhost para a página de pagamento (só em desenvolvimento e teste). */
  permitirUrlLocal: boolean;
  aoMudar?(estado: EstadoConta): void;
  agora?(): number;
  log?(linha: string): void;
}

interface Espera {
  desde: number;
  planoAntes: string | null;
}

const MSG_REDE = 'Não consegui falar com o servidor. Confira sua conexão e tente de novo.';

/** Converte qualquer falha em erro de tela para as ações da conta (entrar, assinar, cancelar). */
export function erroDaConta(falha: Falha): ErroConta {
  const e = (codigo: CodigoErroConta, mensagem: string, tentarDeNovo: boolean): ErroConta => ({ codigo, mensagem, tentarDeNovo });
  switch (falha.tipo) {
    case 'rede':
      return e('rede', MSG_REDE, true);
    case 'timeout':
      return e('timeout', 'O servidor demorou para responder. Tente de novo.', true);
    case 'formato':
      return e('indisponivel', 'O servidor respondeu de um jeito que não entendi. Tente de novo em instantes.', true);
    case 'sem-sessao':
      return e('nao-logada', 'Entre na sua conta para continuar.', false);
    case 'sessao-vencida':
      return e('nao-logada', 'Sua sessão venceu. Entre de novo para continuar.', false);
    case 'http':
      switch (falha.codigo) {
        case 'codigo_invalido':
          return e('codigo-invalido', falha.mensagem ?? 'Esse código não vale. Confira o e-mail ou peça um novo.', false);
        case 'entrada_invalida':
          return e('entrada-invalida', falha.mensagem ?? 'Confira o que você digitou e tente de novo.', false);
        case 'muitas_tentativas':
          return {
            ...e('muitas-tentativas', falha.mensagem ?? 'Muitas tentativas seguidas. Espere um pouco e tente de novo.', true),
            esperarSegundos: falha.esperarSegundos ?? ESPERA_PADRAO_S,
          };
        case 'sem_assinatura':
          return e('sem-assinatura', falha.mensagem ?? 'Você não tem uma assinatura ativa.', false);
        case 'nao_autenticado':
          return e('nao-logada', falha.mensagem ?? 'Entre na sua conta para continuar.', false);
        case 'desconhecido':
          return e('desconhecido', falha.mensagem ?? 'Algo deu errado. Tente de novo.', true);
        default:
          return e('indisponivel', falha.mensagem ?? 'O servidor está instável agora. Tente de novo em instantes.', true);
      }
  }
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export class ServicoConta {
  private sessao: SessaoGuardada | null;
  private guardada = true;
  /** A sessão caiu sozinha (o servidor recusou a renovação); vale até a pessoa entrar de novo. */
  private expirou = false;
  private conta: Conta | null = null;
  private desatualizada = false;
  private espera: Espera | null = null;
  private renovando: Promise<RetornoConta<void>> | null = null;
  private atualizando: Promise<EstadoConta> | null = null;
  private ultimoEmitido = '';

  constructor(private readonly d: DepsServicoConta) {
    this.sessao = d.armazem.ler();
    this.ultimoEmitido = JSON.stringify(this.estado());
  }

  private agora(): number {
    return this.d.agora?.() ?? Date.now();
  }

  private log(linha: string): void {
    (this.d.log ?? ((l: string) => console.error(l)))(linha);
  }

  // ---------- estado ----------

  logada(): boolean {
    return this.sessao !== null;
  }

  estado(): EstadoConta {
    return {
      modo: this.d.temChavePropria() ? 'chave-propria' : this.sessao ? 'conta' : 'sem-conta',
      logada: this.sessao !== null,
      email: this.sessao?.email ?? null,
      conta: this.conta,
      desatualizada: this.desatualizada,
      sessaoGuardada: this.guardada,
      aguardandoPagamento: this.esperaAtiva() !== null,
      sessaoAcabou: this.expirou,
    };
  }

  /** Avisa as telas se algo mudou (também quando a chave própria entra ou sai, o que muda o `modo`). */
  notificar(): void {
    this.emitir();
  }

  private emitir(): void {
    const estado = this.estado();
    const texto = JSON.stringify(estado);
    if (texto === this.ultimoEmitido) return;
    this.ultimoEmitido = texto;
    this.d.aoMudar?.(estado);
  }

  private esperaAtiva(): Espera | null {
    if (this.espera && this.agora() - this.espera.desde > ESPERA_PAGAMENTO_MS) this.espera = null;
    return this.espera;
  }

  /** Ao abrir o app: relê a conta em segundo plano, se já há login guardado. */
  iniciar(): void {
    if (this.sessao) void this.atualizar();
  }

  // ---------- sessão ----------

  private definirSessao(sessao: SessaoGuardada): void {
    registrarSegredo(sessao.tokenAcesso);
    registrarSegredo(sessao.tokenRenovacao);
    this.sessao = sessao;
    this.expirou = false;
    this.guardada = this.d.armazem.guardar(sessao);
    this.emitir();
  }

  /** `expirou`: a sessão caiu sem a pessoa pedir (renovação recusada); sair e excluir a conta não contam. */
  private encerrar(expirou = false): void {
    this.sessao = null;
    this.expirou = expirou;
    this.conta = null;
    this.espera = null;
    this.desatualizada = false;
    this.guardada = true;
    this.d.armazem.apagar();
    this.emitir();
  }

  private venceEmBreve(sessao: Sessao): boolean {
    const vence = Date.parse(sessao.expiraEm);
    return Number.isNaN(vence) || vence - this.agora() < MARGEM_RENOVACAO_MS;
  }

  /** Renova o token. Uma renovação por vez: o servidor troca o token de renovação a cada uso. */
  private renovar(tokenUsado: string): Promise<RetornoConta<void>> {
    const atual = this.sessao;
    if (!atual) return Promise.resolve({ ok: false, falha: { tipo: 'sem-sessao' } });
    // Outra chamada já renovou enquanto esta esperava: vale o token novo.
    if (atual.tokenAcesso !== tokenUsado) return Promise.resolve({ ok: true, valor: undefined });
    this.renovando ??= this.fazerRenovacao(atual).finally(() => {
      this.renovando = null;
    });
    return this.renovando;
  }

  private async fazerRenovacao(atual: SessaoGuardada): Promise<RetornoConta<void>> {
    const r = await this.d.cliente.renovar(atual.tokenRenovacao);
    if (r.ok) {
      if (this.sessao !== atual) return { ok: false, falha: { tipo: 'sem-sessao' } };
      this.definirSessao({ ...r.valor, email: atual.email });
      return { ok: true, valor: undefined };
    }
    const f = r.falha;
    // O servidor recusou o token de renovação: a sessão acabou de verdade. Sem rede ou com o servidor fora, mantém.
    if (f.tipo === 'http' && (f.status === 400 || f.status === 401 || f.status === 403)) {
      if (this.sessao === atual) this.encerrar(true);
      return { ok: false, falha: { tipo: 'sessao-vencida' } };
    }
    return r;
  }

  /** Chamada autenticada: renova perto do vencimento e, num 401, renova e tenta uma vez mais. */
  async chamar<T>(fn: (cliente: ClienteServidorLike, token: string) => Promise<Retorno<T>>): Promise<RetornoConta<T>> {
    const inicio = this.sessao;
    if (!inicio) return { ok: false, falha: { tipo: 'sem-sessao' } };
    if (this.venceEmBreve(inicio)) {
      const r = await this.renovar(inicio.tokenAcesso);
      if (!r.ok) return r;
    }
    const usada = this.sessao;
    if (!usada) return { ok: false, falha: { tipo: 'sem-sessao' } };

    const primeira = await fn(this.d.cliente, usada.tokenAcesso);
    if (primeira.ok || primeira.falha.tipo !== 'http' || primeira.falha.status !== 401) return primeira;

    const r = await this.renovar(usada.tokenAcesso);
    if (!r.ok) return r;
    const nova = this.sessao;
    if (!nova) return { ok: false, falha: { tipo: 'sem-sessao' } };
    const segunda = await fn(this.d.cliente, nova.tokenAcesso);
    if (!segunda.ok && segunda.falha.tipo === 'http' && segunda.falha.status === 401) {
      // O token recém-renovado também foi recusado: não adianta insistir.
      if (this.sessao === nova) this.encerrar(true);
      return { ok: false, falha: { tipo: 'sessao-vencida' } };
    }
    return segunda;
  }

  // ---------- login ----------

  async pedirCodigo(emailBruto: string): Promise<ResultadoConta> {
    const email = emailBruto.trim();
    if (!EMAIL.test(email) || email.length > 254) {
      return { ok: false, erro: { codigo: 'entrada-invalida', mensagem: 'Digite um e-mail válido, como nome@exemplo.com.', tentarDeNovo: false } };
    }
    const r = await this.d.cliente.pedirCodigo(email);
    return r.ok ? { ok: true } : { ok: false, erro: erroDaConta(r.falha) };
  }

  async entrar(emailBruto: string, codigoBruto: string): Promise<ResultadoConta<{ estado: EstadoConta }>> {
    const email = emailBruto.trim();
    const codigo = codigoBruto.replace(/\D/g, '');
    if (!EMAIL.test(email) || email.length > 254) {
      return { ok: false, erro: { codigo: 'entrada-invalida', mensagem: 'Digite um e-mail válido, como nome@exemplo.com.', tentarDeNovo: false } };
    }
    if (!/^\d{6}$/.test(codigo)) {
      return { ok: false, erro: { codigo: 'codigo-invalido', mensagem: 'O código tem 6 números. Confira o e-mail que enviamos.', tentarDeNovo: false } };
    }
    const r = await this.d.cliente.entrar(email, codigo);
    if (!r.ok) return { ok: false, erro: erroDaConta(r.falha) };
    this.conta = r.valor.conta;
    this.desatualizada = false;
    this.definirSessao({ ...r.valor.sessao, email: r.valor.conta.email });
    return { ok: true, estado: this.estado() };
  }

  /** Sai na hora, mesmo sem rede; depois avisa o servidor (best effort) para invalidar o token de renovação. */
  async sair(): Promise<EstadoConta> {
    const s = this.sessao;
    this.encerrar();
    if (!s) return this.estado();
    try {
      let token = s.tokenAcesso;
      if (this.venceEmBreve(s)) {
        // Com o token de acesso vencido o servidor não aceita o "sair": renova só para poder invalidar.
        const r = await this.d.cliente.renovar(s.tokenRenovacao);
        if (r.ok) {
          registrarSegredo(r.valor.tokenAcesso);
          token = r.valor.tokenAcesso;
        }
      }
      await this.d.cliente.sair(token);
    } catch (erro) {
      this.log(`[conta] não consegui avisar o servidor da saída: ${resumoSeguroDeErro(erro)}`);
    }
    return this.estado();
  }

  // ---------- conta, uso e assinatura ----------

  /** Lê plano e uso no servidor. Várias chamadas ao mesmo tempo viram uma só. */
  atualizar(): Promise<EstadoConta> {
    if (!this.sessao) return Promise.resolve(this.estado());
    this.atualizando ??= this.lerConta().finally(() => {
      this.atualizando = null;
    });
    return this.atualizando;
  }

  private async lerConta(): Promise<EstadoConta> {
    const r = await this.chamar((c, token) => c.conta(token));
    if (r.ok) {
      this.conta = r.valor;
      this.desatualizada = false;
      const espera = this.esperaAtiva();
      // O plano mudou depois do pagamento: pronto, não precisa mais esperar.
      if (espera && r.valor.plano !== espera.planoAntes) this.espera = null;
    } else if (r.falha.tipo !== 'sem-sessao' && r.falha.tipo !== 'sessao-vencida') {
      this.desatualizada = true;
    }
    this.emitir();
    return this.estado();
  }

  /** Toda resposta do tutor traz o uso já atualizado. */
  aplicarUso(uso: Uso): void {
    if (this.conta) {
      this.conta = { ...this.conta, uso };
      this.desatualizada = false;
      this.emitir();
    } else if (this.sessao) {
      void this.atualizar();
    }
  }

  /** O servidor recusou por limite: o uso que ele mandou é o mais novo que temos. */
  aplicarLimite(limite: LimiteAtingido): void {
    this.aplicarUso(limite.uso);
  }

  /** Pede a página de pagamento e abre no navegador (só https, ou http local em desenvolvimento e teste). */
  assinar(plano: PlanoPago, ciclo: Ciclo): Promise<ResultadoConta> {
    return this.abrirPagina((c, token) => c.checkout(token, plano, ciclo), 'pagamento');
  }

  /** Abre o portal do cliente (trocar cartão, ver faturas, mudar de plano) no navegador. */
  gerenciar(): Promise<ResultadoConta> {
    return this.abrirPagina((c, token) => c.portal(token), 'portal da assinatura');
  }

  private async abrirPagina(
    pedir: (cliente: ClienteServidorLike, token: string) => Promise<Retorno<string>>,
    nome: string,
  ): Promise<ResultadoConta> {
    const planoAntes = this.conta?.plano ?? null;
    const r = await this.chamar(pedir);
    if (!r.ok) return { ok: false, erro: erroDaConta(r.falha) };
    const url = urlPermitida(r.valor, this.d.permitirUrlLocal);
    if (!url) {
      this.log(`[conta] a página do ${nome} veio de um endereço que o app não abre`);
      return {
        ok: false,
        erro: { codigo: 'url-invalida', mensagem: 'Não consegui abrir a página com segurança. Tente de novo mais tarde.', tentarDeNovo: true },
      };
    }
    try {
      await this.d.abrirExterno(url.href);
    } catch (erro) {
      this.log(`[conta] não consegui abrir o navegador: ${resumoSeguroDeErro(erro)}`);
      return { ok: false, erro: { codigo: 'desconhecido', mensagem: 'Não consegui abrir o navegador. Tente de novo.', tentarDeNovo: true } };
    }
    this.espera = { desde: this.agora(), planoAntes };
    this.emitir();
    return { ok: true };
  }

  /** Ao voltar o foco para o app depois do pagamento no navegador, relê a conta para mostrar o plano novo. */
  async aoVoltarFoco(): Promise<void> {
    if (!this.sessao || !this.esperaAtiva()) return;
    await this.atualizar();
  }

  /** Cancela no fim do período: o acesso continua até `ateEm`, e o aviso diz isso à pessoa. */
  async cancelar(): Promise<ResultadoConta<{ estado: EstadoConta; aviso: string }>> {
    const r = await this.chamar((c, token) => c.cancelar(token));
    if (!r.ok) return { ok: false, erro: erroDaConta(r.falha) };
    if (this.conta) this.conta = { ...this.conta, assinatura: r.valor };
    // O plano quem diz é o servidor: relê a conta para o estado da tela bater com ele.
    const estado = await this.atualizar();
    return { ok: true, estado, aviso: avisoDeCancelamento(r.valor.plano, r.valor.ateEm) };
  }

  /**
   * Apaga a conta no servidor (e-mail, plano e uso; a assinatura acaba na hora, sem reembolso automático).
   * Só depois que o servidor confirma é que a sessão sai do cofre: se falhar, a pessoa continua logada e pode tentar de novo.
   */
  async excluir(): Promise<ResultadoConta<{ estado: EstadoConta }>> {
    const r = await this.chamar((c, token) => c.excluir(token));
    if (!r.ok) return { ok: false, erro: erroDaConta(r.falha) };
    this.encerrar();
    return { ok: true, estado: this.estado() };
  }
}

const NOME_PLANO: Record<string, string> = { pro: 'Pro', fluente: 'Fluente' };

/** "Assinatura cancelada. Você continua no plano Pro até 12 de janeiro de 2027." */
export function avisoDeCancelamento(plano: string | null, ateEm: string | null): string {
  const nome = plano ? NOME_PLANO[plano] : undefined;
  const parte = nome ? `no plano ${nome}` : 'com seu plano';
  const quando = ateEm ? dataPorExtenso(ateEm) : null;
  return quando
    ? `Assinatura cancelada. Você continua ${parte} até ${quando}.`
    : `Assinatura cancelada. Você continua ${parte} até o fim do período já pago.`;
}

function dataPorExtenso(iso: string): string | null {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  return new Date(t).toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Sao_Paulo' });
}
