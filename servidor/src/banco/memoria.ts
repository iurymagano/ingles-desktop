import type {
  Banco,
  LimitesCodigo,
  LimiteFalhas,
  LimitesDeUso,
  RegistroAssinatura,
  RegistroConta,
  TentativaCodigo,
  UsoRegistrado,
} from './interface';

/** Banco em memória: modo local e testes. Some quando o processo termina. */
export class BancoMemoria implements Banco {
  private readonly contas = new Map<string, RegistroConta>();
  private readonly assinaturas = new Map<string, RegistroAssinatura>();
  private readonly uso = new Map<string, number>(); // `${contaId}|${dia}` -> pedidos
  private readonly tentativas = new Map<string, number[]>(); // chave -> instantes (ms)
  private readonly falhas = new Map<string, { falhas: number; desde: number; bloqueadoAte: number | null }>();
  private readonly eventos = new Set<string>();

  async garantirConta(id: string, email: string): Promise<RegistroConta> {
    const atual = this.contas.get(id);
    if (atual) {
      atual.email = email;
      return { ...atual };
    }
    const nova: RegistroConta = { id, email, clienteCobrancaId: null };
    this.contas.set(id, nova);
    return { ...nova };
  }

  async buscarConta(id: string): Promise<RegistroConta | null> {
    const c = this.contas.get(id);
    return c ? { ...c } : null;
  }

  async buscarContaPorCliente(clienteCobrancaId: string): Promise<RegistroConta | null> {
    for (const c of this.contas.values()) if (c.clienteCobrancaId === clienteCobrancaId) return { ...c };
    return null;
  }

  async definirClienteCobranca(contaId: string, clienteCobrancaId: string): Promise<void> {
    const c = this.contas.get(contaId);
    if (c) c.clienteCobrancaId = clienteCobrancaId;
  }

  async excluirConta(id: string): Promise<void> {
    this.contas.delete(id);
    for (const [subId, a] of this.assinaturas) if (a.contaId === id) this.assinaturas.delete(subId);
    for (const chave of this.uso.keys()) if (chave.startsWith(`${id}|`)) this.uso.delete(chave);
  }

  async listarAssinaturas(contaId: string): Promise<RegistroAssinatura[]> {
    return [...this.assinaturas.values()].filter((a) => a.contaId === contaId).map((a) => ({ ...a }));
  }

  async buscarAssinatura(id: string): Promise<RegistroAssinatura | null> {
    const a = this.assinaturas.get(id);
    return a ? { ...a } : null;
  }

  async salvarAssinatura(assinatura: RegistroAssinatura): Promise<void> {
    this.assinaturas.set(assinatura.id, { ...assinatura });
  }

  private contagem(contaId: string, dia: string): { hoje: number; mes: number } {
    const mes = dia.slice(0, 7);
    let hoje = 0;
    let noMes = 0;
    for (const [chave, n] of this.uso) {
      const [id, d] = chave.split('|') as [string, string];
      if (id !== contaId || !d.startsWith(mes)) continue;
      noMes += n;
      if (d === dia) hoje += n;
    }
    return { hoje, mes: noMes };
  }

  async registrarPedido(contaId: string, dia: string, limites: LimitesDeUso): Promise<UsoRegistrado> {
    const { hoje, mes } = this.contagem(contaId, dia);
    if (limites.limiteDia !== null && hoje >= limites.limiteDia) return { permitido: false, bloqueio: 'dia', hoje, mes };
    if (limites.limiteMes !== null && mes >= limites.limiteMes) return { permitido: false, bloqueio: 'mes', hoje, mes };
    const chave = `${contaId}|${dia}`;
    this.uso.set(chave, (this.uso.get(chave) ?? 0) + 1);
    return { permitido: true, bloqueio: null, hoje: hoje + 1, mes: mes + 1 };
  }

  async devolverPedido(contaId: string, dia: string): Promise<void> {
    const chave = `${contaId}|${dia}`;
    const n = this.uso.get(chave) ?? 0;
    if (n > 0) this.uso.set(chave, n - 1);
  }

  async lerUso(contaId: string, dia: string): Promise<{ hoje: number; mes: number }> {
    return this.contagem(contaId, dia);
  }

  async registrarTentativaCodigo(chaves: string[], agora: Date, limites: LimitesCodigo): Promise<TentativaCodigo> {
    const t = agora.getTime();
    const HORA = 3_600_000;
    const MINUTO = 60_000;
    const unicas = [...new Set(chaves)];
    for (const [chave, lista] of this.tentativas) {
      const recentes = lista.filter((x) => x > t - HORA);
      if (recentes.length === 0) this.tentativas.delete(chave);
      else this.tentativas.set(chave, recentes);
    }
    for (const chave of unicas) {
      const lista = (this.tentativas.get(chave) ?? []).sort((a, b) => b - a); // da mais nova para a mais antiga
      const noMinuto = lista.filter((x) => x > t - MINUTO);
      if (noMinuto.length >= limites.porMinuto) {
        const referencia = noMinuto[limites.porMinuto - 1] as number;
        return { permitido: false, motivo: 'minuto', esperarSegundos: segundosAte(referencia + MINUTO, t) };
      }
      if (lista.length >= limites.porHora) {
        const referencia = lista[limites.porHora - 1] as number;
        return { permitido: false, motivo: 'hora', esperarSegundos: segundosAte(referencia + HORA, t) };
      }
    }
    for (const chave of unicas) this.tentativas.set(chave, [...(this.tentativas.get(chave) ?? []), t]);
    return { permitido: true, motivo: null, esperarSegundos: 0 };
  }

  async esperaDoBloqueio(chave: string, agora: Date): Promise<number> {
    const f = this.falhas.get(chave);
    const t = agora.getTime();
    return f?.bloqueadoAte != null && f.bloqueadoAte > t ? segundosAte(f.bloqueadoAte, t) : 0;
  }

  async registrarFalha(chave: string, agora: Date, limite: LimiteFalhas): Promise<number> {
    const t = agora.getTime();
    const atual = this.falhas.get(chave);
    if (atual?.bloqueadoAte != null && atual.bloqueadoAte > t) return segundosAte(atual.bloqueadoAte, t);
    const janelaNova = !atual || atual.bloqueadoAte !== null || atual.desde <= t - limite.janelaSegundos * 1000;
    const falhas = janelaNova ? 1 : atual.falhas + 1;
    const desde = janelaNova ? t : atual.desde;
    if (falhas >= limite.maximo) {
      this.falhas.set(chave, { falhas, desde, bloqueadoAte: t + limite.bloqueioSegundos * 1000 });
      return limite.bloqueioSegundos;
    }
    this.falhas.set(chave, { falhas, desde, bloqueadoAte: null });
    return 0;
  }

  async limparFalhas(chave: string): Promise<void> {
    this.falhas.delete(chave);
  }

  async registrarEvento(id: string): Promise<boolean> {
    if (this.eventos.has(id)) return false;
    this.eventos.add(id);
    return true;
  }

  async esquecerEvento(id: string): Promise<void> {
    this.eventos.delete(id);
  }
}

export function segundosAte(instanteMs: number, agoraMs: number): number {
  return Math.max(1, Math.ceil((instanteMs - agoraMs) / 1000));
}
