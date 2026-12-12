import type { EstadoConta } from '../../shared/conta';
import { PAGAMENTO_INTERVALO_MS, PAGAMENTO_PRAZO_MS, TEXTO_SESSAO_ACABOU } from '../../shared/conta-fluxos';
import {
  ROTULO_ACAO_ASSINATURA,
  TEXTO_AINDA_PENDENTE,
  TEXTO_CANCELAR_FALHOU,
  TEXTO_EXCLUIR_FALHOU,
  TEXTO_EXCLUIR_TEXTO,
  TEXTO_EXCLUIR_TITULO,
  TEXTO_GERENCIAR_DICA,
  TEXTO_NAO_ENTROU,
  TEXTO_SEM_CONTA,
  TEXTO_SEM_LEITURA,
  TEXTO_SO_CHAVE,
  TEXTO_SO_CHAVE_DICA,
  TEXTO_STRIPE_FALHOU,
  TEXTO_USANDO_CHAVE,
  TEXTO_USANDO_CHAVE_DICA,
  acoesDaAssinatura,
  cicloPorExtenso,
  medida,
  notaDoMes,
  textoDaAssinatura,
  textoDoCancelamento,
  type AcaoAssinatura,
} from '../../shared/conta-textos';
import { LIMITE_DIA_GRATIS, PLANOS_PAGOS, nomeDoPlano } from '../../shared/planos';
import { api } from '../comum/api';
import { conta } from '../comum/conta-store';
import { h } from '../comum/dom';
import { icone } from '../comum/icones';
import { criarEscolhaPlano, type EscolhaPlano } from '../comum/escolha-plano';
import { medidorDePedidos, medidorDoMes } from '../comum/medidor';

export interface AreaConta {
  el: HTMLElement;
}

type Painel = 'nenhum' | 'planos' | 'cancelar' | 'excluir';
type Ocupado = 'gerenciar' | 'verificar' | 'cancelar' | 'excluir' | 'sair';
interface Aviso {
  tom: 'falha' | 'neutro' | 'ok';
  texto: string;
}

let sequencia = 0;

function presentes(...nos: Array<Node | null>): Node[] {
  return nos.filter((x): x is Node => x !== null);
}

/**
 * Bloco "Conta" das Preferências: e-mail e Sair, plano e uso, assinatura (com cancelar e gerenciar), a escolha de
 * plano embutida e "Excluir conta". Segue o estado da conta (`conta-store`): relê ao abrir e quando a janela volta ao foco.
 */
export function criarAreaConta(): AreaConta {
  const n = ++sequencia;
  const idTitulo = `conta-t-${n}`;
  let painel: Painel = 'nenhum';
  let ocupado: Ocupado | null = null;
  let aviso: Aviso | null = null;
  let ultimo = '';
  let acompanhando: ReturnType<typeof setInterval> | null = null;
  /** A escolha de plano fica a mesma enquanto o painel está aberto, para um redesenho não zerar plano, ciclo e avisos. */
  let escolha: EscolhaPlano | null = null;

  const corpo = h('div', { class: 'corpo-conta' });
  const el = h('section', { class: 'bloco conta', 'aria-labelledby': idTitulo }, h('h2', { id: idTitulo }, 'Conta'), corpo);

  // ---------- peças ----------

  function botao(rotulo: string, opcoes: { principal?: boolean; perigo?: boolean; foco: string; ao: () => void; ocupado?: string; desligado?: boolean }): HTMLButtonElement {
    const b = h('button', {
      class: `btn${opcoes.principal ? ' primario' : ''}${opcoes.perigo ? ' perigo' : ''}`,
      type: 'button',
      'data-foco': opcoes.foco,
    });
    if (opcoes.ocupado) {
      b.disabled = true;
      b.setAttribute('aria-busy', 'true');
      b.replaceChildren(h('span', { class: 'anel' }), opcoes.ocupado);
    } else {
      b.textContent = rotulo;
      b.disabled = opcoes.desligado === true;
    }
    b.addEventListener('click', () => {
      if (!b.disabled) opcoes.ao();
    });
    return b;
  }

  function mensagem(a: Aviso | null): HTMLElement | null {
    if (!a) return null;
    return a.tom === 'falha'
      ? h('p', { class: 'cmsg falha', role: 'alert' }, icone('alerta'), a.texto)
      : h('p', { class: `cmsg ${a.tom}`, role: 'status' }, a.texto);
  }

  function linhaDado(rotulo: string, ...conteudo: Array<Node | string>): HTMLElement {
    return h('div', null, h('dt', null, rotulo), h('dd', null, ...conteudo));
  }

  // ---------- ações ----------

  function terminar(proximoAviso: Aviso | null = null): void {
    ocupado = null;
    aviso = proximoAviso;
    desenhar();
  }

  async function sair(): Promise<void> {
    ocupado = 'sair';
    desenhar();
    painel = 'nenhum';
    await conta.sair();
    terminar();
  }

  async function gerenciar(): Promise<void> {
    ocupado = 'gerenciar';
    aviso = null;
    desenhar();
    const r = await api.conta.gerenciar().catch(() => ({ ok: false as const }));
    terminar(r.ok ? null : { tom: 'falha', texto: TEXTO_STRIPE_FALHOU });
  }

  async function verificar(): Promise<void> {
    ocupado = 'verificar';
    aviso = null;
    desenhar();
    const e = await conta.atualizar().catch(() => null);
    const aindaPendente = e?.conta?.assinatura?.status === 'pendente';
    terminar(aindaPendente || !e ? { tom: 'neutro', texto: TEXTO_AINDA_PENDENTE } : null);
  }

  async function cancelarAssinatura(): Promise<void> {
    ocupado = 'cancelar';
    aviso = null;
    desenhar();
    const r = await api.conta.cancelar().catch(() => null);
    if (r?.ok) {
      conta.usar(r.estado);
      painel = 'nenhum';
      terminar({ tom: 'ok', texto: r.aviso });
      return;
    }
    if (r && !r.ok && r.erro.codigo === 'sem-assinatura') {
      painel = 'nenhum';
      await conta.atualizar().catch(() => null);
      terminar();
      return;
    }
    terminar({ tom: 'falha', texto: TEXTO_CANCELAR_FALHOU });
  }

  async function excluirConta(): Promise<void> {
    ocupado = 'excluir';
    aviso = null;
    desenhar();
    const r = await conta.excluir().catch(() => null);
    if (r?.ok) {
      painel = 'nenhum';
      terminar();
      return;
    }
    terminar({ tom: 'falha', texto: TEXTO_EXCLUIR_FALHOU });
  }

  /** Depois que a Stripe abriu: relê a conta de tempos em tempos até a assinatura aparecer (ou passar o prazo). */
  function acompanharPagamento(): void {
    pararAcompanhamento();
    const inicio = Date.now();
    acompanhando = setInterval(() => {
      if (painel !== 'planos' || Date.now() - inicio > PAGAMENTO_PRAZO_MS) {
        pararAcompanhamento();
        return;
      }
      void conta.atualizar().catch(() => null);
    }, PAGAMENTO_INTERVALO_MS);
  }
  function pararAcompanhamento(): void {
    if (acompanhando) clearInterval(acompanhando);
    acompanhando = null;
  }

  function abrirPlanos(): void {
    painel = 'planos';
    aviso = null;
    escolha = criarEscolhaPlano({ aoAbrirStripe: () => acompanharPagamento() });
    desenhar();
    escolha.focar();
  }
  function fecharPlanos(): void {
    painel = 'nenhum';
    escolha = null;
    pararAcompanhamento();
    desenhar();
    corpo.querySelector<HTMLElement>('[data-foco="assinatura-principal"]')?.focus();
  }
  function abrirConfirmacao(qual: 'cancelar' | 'excluir'): void {
    painel = qual;
    aviso = null;
    desenhar();
    corpo.querySelector<HTMLElement>('[data-foco="confirma-recusar"]')?.focus();
  }
  function fecharConfirmacao(voltarPara: string): void {
    painel = 'nenhum';
    desenhar();
    corpo.querySelector<HTMLElement>(`[data-foco="${voltarPara}"]`)?.focus();
  }

  function aoAcao(acao: AcaoAssinatura): void {
    if (acao === 'assinar' || acao === 'assinar-de-novo') abrirPlanos();
    else if (acao === 'gerenciar') void gerenciar();
    else if (acao === 'cancelar') abrirConfirmacao('cancelar');
    else void verificar();
  }

  // ---------- telas do bloco ----------

  function cabecalho(email: string): HTMLElement {
    return h(
      'div',
      { class: 'cab-conta' },
      h('span', { class: 'email', title: email }, email),
      botao('Sair', { foco: 'sair', ao: () => void sair(), ...(ocupado === 'sair' ? { ocupado: 'Saindo…' } : {}) }),
    );
  }

  function semEntrar(e: EstadoConta): Node[] {
    const soChave = e.modo === 'chave-propria';
    return presentes(
      e.modo === 'sem-conta' && e.sessaoAcabou ? h('p', { class: 'cmsg neutro', role: 'status' }, TEXTO_SESSAO_ACABOU) : null,
      h(
        'div',
        null,
        h('p', { class: 'email solto' }, soChave ? TEXTO_SO_CHAVE : TEXTO_NAO_ENTROU),
        h('p', { class: 'dica dica-conta' }, soChave ? TEXTO_SO_CHAVE_DICA : TEXTO_SEM_CONTA),
      ),
      h(
        'div',
        { class: 'acoes-conta' },
        botao('Entrar', { principal: !soChave, foco: 'entrar', ao: () => void api.estado.abrirChat('entrar') }),
      ),
    );
  }

  function linhaDoPlano(e: EstadoConta & { conta: NonNullable<EstadoConta['conta']> }): HTMLElement {
    const c = e.conta;
    const ciclo = c.plano !== 'gratis' && c.assinatura ? `, cobrança ${cicloPorExtenso(c.assinatura.ciclo)}` : '';
    return h('dl', { class: 'dados' }, linhaDado('Plano', h('strong', null, nomeDoPlano(c.plano)), ciclo));
  }

  function blocoDeUso(e: EstadoConta & { conta: NonNullable<EstadoConta['conta']> }): HTMLElement {
    const c = e.conta;
    if (c.plano === 'gratis') {
      const limite = c.uso.limiteDia ?? LIMITE_DIA_GRATIS;
      const m = medida(c.uso.hoje, limite);
      return h(
        'div',
        { class: 'uso' },
        h('div', { class: 'medidas' }, h('span', null, 'Uso de hoje'), h('span', null, h('b', null, m.usados), m.resto)),
        medidorDePedidos({ usados: c.uso.hoje, limite, periodo: 'hoje', rotulo: 'Pedidos usados hoje' }),
        h('p', { class: 'dica' }, 'O contador volta a zero amanhã, à 0h (horário de Brasília).'),
      );
    }
    const limite = c.uso.limiteMes ?? PLANOS_PAGOS[c.plano].limiteMes;
    const m = medida(c.uso.mes, limite);
    return h(
      'div',
      { class: 'uso' },
      h('div', { class: 'medidas' }, h('span', null, 'Uso neste mês'), h('span', null, h('b', null, m.usados), m.resto)),
      medidorDoMes({ usados: c.uso.mes, limite, periodo: 'neste mês', rotulo: 'Pedidos usados neste mês', marca: PLANOS_PAGOS[c.plano].limiteAvancado }),
      h('p', { class: 'dica' }, notaDoMes(c.plano, c.uso)),
    );
  }

  function linhaDaAssinatura(e: EstadoConta & { conta: NonNullable<EstadoConta['conta']> }): HTMLElement {
    const t = textoDaAssinatura(e.conta.assinatura, new Date());
    const conteudo = t.selo
      ? h('div', { class: 'ass' }, h('span', { class: `selo${t.selo.tom === 'ok' ? ' ok' : t.selo.tom === 'err' ? ' err' : ''}` }, t.selo.texto), h('span', null, t.texto))
      : h('span', null, t.texto);
    return h('dl', { class: 'dados' }, linhaDado('Assinatura', conteudo));
  }

  function confirmacao(titulo: string, texto: string, acao: { rotulo: string; ocupado: string; ao: () => void }, recusar: { rotulo: string; ao: () => void }): HTMLElement {
    const id = `confirma-t-${n}`;
    return h(
      'div',
      { class: 'confirma', role: 'group', 'aria-labelledby': id },
      h('p', { id }, h('b', null, titulo), ' ', texto),
      h(
        'div',
        { class: 'acoes-conta' },
        botao(acao.rotulo, { perigo: true, foco: 'confirma-acao', ao: acao.ao, ...(ocupado === 'cancelar' || ocupado === 'excluir' ? { ocupado: acao.ocupado } : {}) }),
        botao(recusar.rotulo, { foco: 'confirma-recusar', ao: recusar.ao, desligado: ocupado === 'cancelar' || ocupado === 'excluir' }),
      ),
    );
  }

  function comConta(e: EstadoConta & { conta: NonNullable<EstadoConta['conta']> }): Node[] {
    const c = e.conta;
    const partes: Array<Node | null> = [cabecalho(c.email)];
    if (e.modo === 'chave-propria') {
      partes.push(h('p', { class: 'dica nota-chave' }, h('b', null, `${TEXTO_USANDO_CHAVE}.`), ' ', TEXTO_USANDO_CHAVE_DICA));
    }
    partes.push(linhaDoPlano(e));

    if (painel === 'planos' && escolha) {
      const idPlanos = `planos-t-${n}`;
      partes.push(
        h(
          'div',
          { class: 'cab-campo' },
          h('h3', { class: 'titulo-planos', id: idPlanos }, 'Escolha seu plano'),
          h('button', { class: 'link', type: 'button', 'data-foco': 'planos-fechar', onclick: () => fecharPlanos() }, 'Fechar'),
        ),
        escolha.el,
      );
      return presentes(...partes);
    }

    partes.push(blocoDeUso(e), linhaDaAssinatura(e));
    const acoes = acoesDaAssinatura(c.assinatura?.status ?? null);

    if (painel === 'cancelar' && c.assinatura) {
      const t = textoDoCancelamento(c.plano, c.assinatura.ateEm);
      partes.push(
        confirmacao(
          t.titulo,
          t.texto,
          { rotulo: 'Cancelar assinatura', ocupado: 'Cancelando…', ao: () => void cancelarAssinatura() },
          { rotulo: `Manter o ${nomeDoPlano(c.plano)}`, ao: () => fecharConfirmacao('assinatura-cancelar') },
        ),
      );
      partes.push(mensagem(aviso));
      return presentes(...partes);
    }

    const botoes = acoes.map(({ acao, principal }, i) => {
      const rotulo = ROTULO_ACAO_ASSINATURA[acao];
      const foco = i === 0 ? 'assinatura-principal' : `assinatura-${acao}`;
      const ocup = acao === 'gerenciar' && ocupado === 'gerenciar' ? 'Abrindo a Stripe…' : acao === 'verificar' && ocupado === 'verificar' ? 'Verificando…' : undefined;
      const b = botao(rotulo, { principal, foco, ao: () => aoAcao(acao), ...(ocup ? { ocupado: ocup } : {}) });
      if (acao === 'cancelar') b.setAttribute('data-foco', 'assinatura-cancelar');
      return b;
    });
    partes.push(h('div', { class: 'acoes-conta' }, ...botoes));
    partes.push(mensagem(aviso));
    if (acoes.some((a) => a.acao === 'gerenciar')) partes.push(h('p', { class: 'dica' }, TEXTO_GERENCIAR_DICA));

    if (painel === 'excluir') {
      partes.push(
        confirmacao(
          TEXTO_EXCLUIR_TITULO,
          TEXTO_EXCLUIR_TEXTO,
          { rotulo: 'Excluir conta', ocupado: 'Excluindo…', ao: () => void excluirConta() },
          { rotulo: 'Cancelar', ao: () => fecharConfirmacao('excluir-abrir') },
        ),
      );
    } else {
      partes.push(h('button', { class: 'link excluir-conta', type: 'button', 'data-foco': 'excluir-abrir', onclick: () => abrirConfirmacao('excluir') }, 'Excluir conta'));
    }
    return presentes(...partes);
  }

  /** Entrou, mas ainda sem os dados (carregando, ou o servidor não respondeu). */
  function semDados(e: EstadoConta): Node[] {
    return [
      cabecalho(e.email ?? ''),
      e.desatualizada
        ? h(
            'div',
            { class: 'campo' },
            h('p', { class: 'cmsg falha', role: 'alert' }, icone('alerta'), TEXTO_SEM_LEITURA),
            h('div', { class: 'acoes-conta' }, botao('Tentar de novo', { foco: 'tentar', ao: () => void conta.atualizar().catch(() => null), })),
          )
        : h('p', { class: 'dica' }, 'Carregando os dados da conta…'),
    ];
  }

  function desenhar(): void {
    const e = conta.dados;
    const ativo = document.activeElement;
    const foco = ativo instanceof HTMLElement && corpo.contains(ativo) ? ativo.dataset.foco : undefined;
    if (!e) {
      corpo.replaceChildren();
      return;
    }
    const filhos = e.logada ? (e.conta ? comConta({ ...e, conta: e.conta }) : semDados(e)) : semEntrar(e);
    corpo.replaceChildren(...filhos);
    if (foco) corpo.querySelector<HTMLElement>(`[data-foco="${foco}"]`)?.focus();
  }

  // ---------- ligação com o estado ----------

  conta.aoMudar((e) => {
    // Sem mudança nos números, não redesenha: a pessoa pode estar no meio de uma confirmação.
    const chave = JSON.stringify(e);
    if (chave === ultimo) return;
    ultimo = chave;
    if (!e.logada) {
      painel = 'nenhum';
      escolha = null;
      pararAcompanhamento();
    } else if (painel === 'planos' && e.conta?.assinatura && e.conta.assinatura.status !== 'cancelada') {
      // A assinatura apareceu (a Stripe confirmou): a escolha de plano some.
      painel = 'nenhum';
      escolha = null;
      pararAcompanhamento();
    }
    desenhar();
  });
  // Esc fecha a confirmação ou a escolha de plano (sem cancelar nada) antes de fechar a janela de Preferências.
  el.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape' || painel === 'nenhum' || ocupado !== null) return;
    ev.stopPropagation();
    ev.preventDefault();
    if (painel === 'planos') fecharPlanos();
    else fecharConfirmacao(painel === 'cancelar' ? 'assinatura-cancelar' : 'excluir-abrir');
  });
  window.addEventListener('focus', () => void conta.atualizarSeVelho().catch(() => null));
  void conta.atualizar().catch(() => null);

  return { el };
}
