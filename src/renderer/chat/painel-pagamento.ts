import type { Conta } from '../../shared/conta';
import { fasePagamento, proximaConsulta, textoDoSucesso } from '../../shared/conta-fluxos';
import type { FasePagamento } from '../../shared/conta-fluxos';
import { conta as lojaConta } from '../comum/conta-store';
import { h } from '../comum/dom';
import { icone } from '../comum/icones';

type Ouvinte = (fase: FasePagamento, conta: Conta | null) => void;

/**
 * Acompanha o pagamento depois que a Stripe abriu no navegador: lê a conta a cada 3 s por 2 minutos, volta a ler
 * quando a janela ganha o foco e, passado o prazo, segue de 30 em 30 s enquanto a assinatura estiver pendente.
 * Continua valendo depois de "Voltar ao chat": se o pagamento passar, a tela de sucesso aparece.
 */
export class AcompanhaPagamento {
  private inicio = 0;
  private vivo = false;
  private consultando = false;
  private timer: number | null = null;
  private faseAtual: FasePagamento = 'confirmando';
  private contaAtual: Conta | null = null;
  private readonly ouvintes = new Set<Ouvinte>();

  get ativo(): boolean {
    return this.vivo;
  }
  get fase(): FasePagamento {
    return this.faseAtual;
  }
  get conta(): Conta | null {
    return this.contaAtual;
  }

  aoMudar(cb: Ouvinte): () => void {
    this.ouvintes.add(cb);
    return () => this.ouvintes.delete(cb);
  }

  iniciar(): void {
    this.parar();
    this.vivo = true;
    this.inicio = Date.now();
    this.faseAtual = 'confirmando';
    this.contaAtual = null;
    void this.consultar();
  }

  parar(): void {
    this.vivo = false;
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = null;
  }

  /** Lê já: "Verificar de novo" e a janela voltando ao foco. */
  verificarAgora(): Promise<void> {
    if (!this.vivo) return Promise.resolve();
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = null;
    return this.consultar();
  }

  private async consultar(): Promise<void> {
    if (!this.vivo || this.consultando) return;
    this.consultando = true;
    const estado = await lojaConta.atualizar().catch(() => null);
    this.consultando = false;
    if (!this.vivo) return;
    const dados = estado?.conta ?? this.contaAtual;
    this.contaAtual = dados;
    const nova = fasePagamento(dados, Date.now() - this.inicio);
    const mudou = nova !== this.faseAtual;
    this.faseAtual = nova;
    if (nova === 'sucesso') this.vivo = false;
    if (mudou) for (const cb of [...this.ouvintes]) cb(nova, dados);
    const esperando = estado?.aguardandoPagamento === true || dados?.assinatura?.status === 'pendente';
    const espera = proximaConsulta(nova, esperando);
    if (this.vivo && espera !== null) this.timer = window.setTimeout(() => void this.consultar(), espera);
  }
}

export const pagamento = new AcompanhaPagamento();

export interface OpcoesPainelPagamento {
  /** "Voltar ao chat" (o acompanhamento continua). */
  aoVoltar: () => void;
  /** "Continuar" na tela de sucesso. */
  aoContinuar: () => void;
}

export interface PainelPagamento {
  el: HTMLElement;
  focar(): void;
  destruir(): void;
}

/** Tela de volta do pagamento: Confirmando, Sucesso ou Demora, trocando sozinha conforme o acompanhamento. */
export function criarPainelPagamento(o: OpcoesPainelPagamento): PainelPagamento {
  const painel = h('div', { class: 'painel centro' });
  let foco: HTMLElement | null = null;
  let verificando = false;

  function confirmando(): HTMLElement {
    const voltar = h('button', { class: 'btn g', type: 'button', onclick: () => o.aoVoltar() }, 'Voltar ao chat');
    foco = voltar;
    return h(
      'div',
      { class: 'corpo', role: 'status', 'aria-live': 'polite' },
      h('div', { class: 'pensando', 'aria-hidden': 'true' }, h('span', { class: 'ponto' }), h('span', { class: 'ponto' }), h('span', { class: 'ponto' })),
      h(
        'div',
        null,
        h('h2', { class: 'titulo' }, 'Confirmando pagamento…'),
        h('p', { class: 'texto' }, 'Termine o pagamento na Stripe, no navegador. Quando ele for aprovado, o plano muda aqui sozinho.'),
      ),
      h('div', null, voltar),
    );
  }

  function sucesso(c: Conta): HTMLElement {
    const t = textoDoSucesso(c);
    const continuar = h('button', { class: 'btn primario g', type: 'button', onclick: () => o.aoContinuar() }, 'Continuar');
    foco = continuar;
    return h(
      'div',
      { class: 'corpo', role: 'status', 'aria-live': 'polite' },
      h('div', { class: 'selo-grande ok' }, icone('chk')),
      h('div', null, h('h2', { class: 'titulo' }, t.titulo), h('p', { class: 'texto' }, t.texto)),
      h('ul', { class: 'lista-ganho' }, ...t.ganhos.map((g) => h('li', null, icone('chk'), g))),
      continuar,
    );
  }

  function demora(): HTMLElement {
    const de = h('button', { class: 'btn primario g', type: 'button' });
    de.addEventListener('click', () => {
      if (verificando) return;
      verificando = true;
      desenharDe();
      void pagamento.verificarAgora().finally(() => {
        verificando = false;
        desenharDe();
      });
    });
    function desenharDe(): void {
      de.disabled = verificando;
      if (verificando) {
        de.setAttribute('aria-busy', 'true');
        de.replaceChildren(h('span', { class: 'anel' }), 'Verificando…');
      } else {
        de.removeAttribute('aria-busy');
        de.replaceChildren('Verificar de novo');
      }
    }
    desenharDe();
    foco = de;
    return h(
      'div',
      { class: 'corpo', role: 'status', 'aria-live': 'polite' },
      h('div', { class: 'selo-grande espera' }, icone('atualizar')),
      h(
        'div',
        null,
        h('h2', { class: 'titulo' }, 'Ainda não confirmou.'),
        h('p', { class: 'texto' }, 'Alguns pagamentos levam alguns minutos para ser aprovados. Você pode usar o app: o plano muda assim que a confirmação chegar.'),
      ),
      h('div', { class: 'dois' }, de, h('button', { class: 'btn g', type: 'button', onclick: () => o.aoVoltar() }, 'Voltar ao chat')),
    );
  }

  function desenhar(fase: FasePagamento, c: Conta | null): void {
    const ativo = document.activeElement;
    const tinhaFoco = ativo !== null && painel.contains(ativo);
    verificando = false;
    painel.replaceChildren(fase === 'sucesso' && c ? sucesso(c) : fase === 'demora' ? demora() : confirmando());
    // A tela troca sozinha: o foco acompanha o botão novo para quem usa o teclado não ficar perdido.
    if (tinhaFoco) foco?.focus();
  }

  desenhar(pagamento.fase, pagamento.conta);
  const solta = pagamento.aoMudar((fase, c) => desenhar(fase, c));

  return {
    el: painel,
    focar: () => foco?.focus(),
    destruir: solta,
  };
}
