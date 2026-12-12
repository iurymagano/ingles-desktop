import type { EstadoConta } from '../../shared/conta';
import { api } from './api';

type Ouvinte = (e: EstadoConta) => void;

/** Não pergunta ao servidor de novo (ao voltar o foco) se a última resposta tem menos que isso. */
const IDADE_MINIMA_MS = 5000;

/**
 * Estado da conta nas telas (chat e Preferências), sincronizado com o main. O main guarda a sessão e os tokens;
 * aqui só chega o que a tela mostra. O main também diz quando a sessão acabou sozinha (`sessaoAcabou`).
 */
class ContaStore {
  private atual: EstadoConta | null = null;
  private ultimaLeitura = 0;
  private readonly ouvintes = new Set<Ouvinte>();
  private readonly aoExpirar = new Set<() => void>();

  get dados(): EstadoConta | null {
    return this.atual;
  }

  aoMudar(cb: Ouvinte): () => void {
    this.ouvintes.add(cb);
    if (this.atual) cb(this.atual);
    return () => this.ouvintes.delete(cb);
  }

  /** Dispara quando a sessão acaba sozinha (não quando a pessoa sai ou exclui a conta, nem em outra janela). */
  aoSessaoAcabar(cb: () => void): () => void {
    this.aoExpirar.add(cb);
    return () => this.aoExpirar.delete(cb);
  }

  private aplicar(e: EstadoConta): void {
    const caiu = !e.logada && e.sessaoAcabou && this.atual?.sessaoAcabou !== true;
    this.atual = e;
    this.ultimaLeitura = Date.now();
    for (const cb of [...this.ouvintes]) cb(e);
    if (caiu) for (const cb of [...this.aoExpirar]) cb();
  }

  async iniciar(): Promise<void> {
    api.conta.aoMudar((e) => this.aplicar(e));
    this.aplicar(await api.conta.obter());
  }

  /** Lê plano e uso no servidor. Sem login, só devolve o estado de agora. */
  async atualizar(): Promise<EstadoConta> {
    if (this.atual && !this.atual.logada) return this.atual;
    const e = await api.conta.atualizar();
    this.aplicar(e);
    return e;
  }

  /** Para quando a janela volta ao foco: atualiza só se a última leitura já ficou velha. */
  async atualizarSeVelho(): Promise<void> {
    if (!this.atual?.logada || Date.now() - this.ultimaLeitura < IDADE_MINIMA_MS) return;
    await this.atualizar();
  }

  /** Usa o estado que uma ação (entrar, cancelar) já devolveu. */
  usar(e: EstadoConta): void {
    this.aplicar(e);
  }

  async sair(): Promise<void> {
    this.aplicar(await api.conta.sair());
  }

  async excluir(): ReturnType<typeof api.conta.excluir> {
    const r = await api.conta.excluir();
    if (r.ok) this.aplicar(r.estado);
    return r;
  }
}

export const conta = new ContaStore();
