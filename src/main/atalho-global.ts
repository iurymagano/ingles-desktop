import {
  type EstadoAtalho,
  type ResultadoAtalho,
  mensagemEmUso,
  rotuloDoAtalho,
  validarAtalho,
} from '../shared/atalho';
import type { Plataforma } from '../shared/tipos';

/** O pedaço de `globalShortcut` que usamos (nos testes entra um registro falso). */
export interface RegistroDeAtalhos {
  register(acelerador: string, aoDisparar: () => void): boolean;
  unregister(acelerador: string): void;
}

export interface OpcoesAtalho {
  registro: RegistroDeAtalhos;
  plataforma: Plataforma;
  /** Sessão Wayland: o registro pode dar certo e mesmo assim o sistema nunca entregar a tecla. */
  wayland: boolean;
  /** A pessoa usou o atalho. */
  aoDisparar: () => void;
  /** Guarda a combinação nas preferências (só depois de o sistema aceitar o registro). */
  salvar: (acelerador: string) => void;
  /** O registro mudou: estado novo e a combinação que está de fato registrada (ou null). */
  aoMudar: (estado: EstadoAtalho, ativo: string | null) => void;
  /** Para o log: erros do sistema ao registrar. */
  aoErro?: (erro: unknown) => void;
}

/**
 * Cuida do atalho global que abre o chat e explica o texto copiado: registra, troca por outra
 * combinação sem perder a anterior se o sistema recusar, avisa quando outro app já usa a combinação
 * e solta tudo ao sair.
 */
export class AtalhoGlobal {
  private ativo: string | null = null;
  private estado: EstadoAtalho = 'ativo';

  constructor(private readonly o: OpcoesAtalho) {}

  /** A combinação que está registrada agora (null se o sistema recusou ou ainda não registrou). */
  get registrado(): string | null {
    return this.ativo;
  }

  get situacao(): EstadoAtalho {
    return this.estado;
  }

  /** Registra a combinação guardada. Se estiver ocupada, fica 'em-uso' e a pessoa é avisada nas Preferências. */
  iniciar(desejado: string): void {
    if (this.tentar(desejado)) this.ativar(desejado);
    else {
      this.ativo = null;
      this.estado = 'em-uso';
      this.o.aoMudar(this.estado, null);
    }
  }

  /**
   * O que acontece quando a pessoa escolhe outra combinação nas Preferências: valida, tenta
   * registrar e só então guarda. Se o sistema recusar, a combinação anterior continua valendo.
   */
  definir(texto: string): ResultadoAtalho {
    const v = validarAtalho(texto, this.o.plataforma);
    if (!v.ok) return v;
    const novo = v.acelerador;
    if (novo === this.ativo) return v;

    const anterior = this.ativo;
    if (anterior) this.soltar(anterior);
    if (!this.tentar(novo)) {
      // Devolve a combinação que valia antes, para a pessoa não ficar sem atalho por ter errado a digitação.
      if (anterior && this.tentar(anterior)) this.ativo = anterior;
      else {
        this.ativo = null;
        this.estado = 'em-uso';
        this.o.aoMudar(this.estado, null);
      }
      return { ok: false, mensagem: mensagemEmUso(rotuloDoAtalho(novo, this.o.plataforma)) };
    }
    this.ativar(novo);
    this.o.salvar(novo);
    return v;
  }

  /** Solta o atalho (ao sair do app). */
  parar(): void {
    if (this.ativo) this.soltar(this.ativo);
    this.ativo = null;
  }

  private ativar(acelerador: string): void {
    this.ativo = acelerador;
    this.estado = this.o.wayland ? 'wayland' : 'ativo';
    this.o.aoMudar(this.estado, acelerador);
  }

  private tentar(acelerador: string): boolean {
    try {
      return this.o.registro.register(acelerador, this.o.aoDisparar);
    } catch (erro) {
      this.o.aoErro?.(erro);
      return false;
    }
  }

  private soltar(acelerador: string): void {
    try {
      this.o.registro.unregister(acelerador);
    } catch (erro) {
      this.o.aoErro?.(erro);
    }
  }
}

/** Registro falso para os testes: não toca no teclado do computador de quem roda. */
export interface RegistroDeTeste extends RegistroDeAtalhos {
  registrados(): string[];
  /** Faz de conta que outro app já usa esta combinação. */
  ocupar(acelerador: string): void;
  /** Aperta a combinação. Devolve se alguém estava ouvindo. */
  disparar(acelerador: string): boolean;
}

export function criarRegistroDeTeste(): RegistroDeTeste {
  const ouvintes = new Map<string, () => void>();
  const ocupadas = new Set<string>();
  return {
    register: (acelerador, aoDisparar) => {
      if (ocupadas.has(acelerador)) return false;
      ouvintes.set(acelerador, aoDisparar);
      return true;
    },
    unregister: (acelerador) => {
      ouvintes.delete(acelerador);
    },
    registrados: () => [...ouvintes.keys()],
    ocupar: (acelerador) => {
      ocupadas.add(acelerador);
    },
    disparar: (acelerador) => {
      const ouvinte = ouvintes.get(acelerador);
      ouvinte?.();
      return ouvinte !== undefined;
    },
  };
}
