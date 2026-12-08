import './controles.css';
import './controle-microfone.css';
import { TAXA_FALA, textoTempo } from '../../shared/audio-pcm';
import { dicasDaFala } from '../../shared/dicas-fala';
import { type AvisoMicrofone, avisoDePermissao, legendaDaNota, textoDoModelo } from '../../shared/microfone-textos';
import { type Comparacao, compararFala, notaDe } from '../../shared/pronuncia';
import type { StatusFala } from '../../shared/tipos';
import { api } from './api';
import { player } from './audio';
import { alternar } from './botao-audio';
import { pararLoopAtual } from './controle-repetir';
import { h } from './dom';
import { ErroGravacao, type Gravacao, iniciarGravacao } from './gravador';
import { icone, trocarIcone } from './icones';

const BARRAS = 31;
const ALTURA_MIN_PX = 4;
const ALTURA_MAX_PX = 44;
/** Gravações menores que isto são só um clique sem querer. */
const MINIMO_S = 0.4;

interface Sessao {
  fechar(): void;
}
let sessaoAtual: Sessao | null = null;

/** Fecha o painel do microfone (e descarta a gravação), se estiver aberto. */
export function fecharMicrofone(): void {
  sessaoAtual?.fechar();
}

export interface OpcoesMicrofone {
  /**
   * Dica(s) do tutor já visíveis na tela para este texto (a `dica_br` do trecho). A tabela local de
   * dicas do resultado não repete o que elas já dizem.
   */
  dicaDoTutor?: string | undefined;
}

/**
 * Botão do microfone: abre o painel "Fale", grava a pronúncia e mostra palavra por palavra o que
 * saiu certo. Vai ao lado de qualquer botão de áudio; `idAudio` é o mesmo do botão de áudio
 * (o "Ouvir de novo" acende ele) e `texto` é a frase em inglês que o aluno deve falar.
 */
export function botaoMicrofone(idAudio: string, texto: string, opcoes: OpcoesMicrofone = {}): HTMLButtonElement {
  const rotulo = `Treinar a pronúncia: ${texto}`;
  const botao = h(
    'button',
    { class: 'mc', type: 'button', 'data-mic-id': idAudio, 'aria-label': rotulo, title: rotulo, 'aria-haspopup': 'dialog' },
    icone('mic'),
  );
  botao.addEventListener('click', () => abrir(botao, idAudio, texto, opcoes));
  return botao;
}

function nivelParaAltura(nivel: number): number {
  const v = Math.min(1, Math.sqrt(nivel * 5));
  return ALTURA_MIN_PX + v * (ALTURA_MAX_PX - ALTURA_MIN_PX);
}

function abrir(botao: HTMLButtonElement, idAudio: string, texto: string, opcoes: OpcoesMicrofone): void {
  if (sessaoAtual) return;
  // Nada de som concorrendo com o microfone.
  pararLoopAtual();
  player.parar();

  const raiz = document.querySelector<HTMLElement>('.janela') ?? document.body;
  let fechado = false;
  let tentativa = 0;
  let gravacao: Gravacao | null = null;
  let modelo: StatusFala | null = null;
  let aoDesenhar: Array<() => void> = [];
  let aoQuadro: ((nivel: number, segundos: number) => void) | null = null;
  let atualizarModelo: (() => void) | null = null;

  const corpo = h('div', { class: 'ms-corpo' });
  const sheet = h(
    'div',
    { class: 'ms-sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Treino de pronúncia', tabindex: '-1' },
    corpo,
  );
  const veu = h('div', { class: 'ms-veu' }, sheet);
  veu.addEventListener('click', (e) => {
    if (e.target === veu) fechar();
  });

  function limparDesenho(): void {
    for (const f of aoDesenhar) f();
    aoDesenhar = [];
    aoQuadro = null;
    atualizarModelo = null;
  }

  /** Troca o conteúdo do painel; quem desenha chama `limparDesenho()` antes de montar os filhos. */
  function mostrar(foco: HTMLElement | null, ...filhos: Array<Node | null>): void {
    corpo.replaceChildren(...filhos.filter((f): f is Node => f !== null));
    (foco ?? sheet).focus({ preventScroll: true });
  }

  function linhaModelo(): HTMLElement {
    const el = h('p', { class: 'ms-modelo', role: 'status', hidden: true });
    const barra = h('span', { class: 'ms-prog-i' });
    const trilho = h('span', { class: 'ms-prog', hidden: true }, barra);
    const caixa = h('div', { class: 'ms-modelo-caixa' }, el, trilho);
    atualizarModelo = () => {
      const t = modelo ? textoDoModelo(modelo.estado, modelo.pct) : null;
      el.hidden = t === null;
      el.textContent = t ?? '';
      const baixando = modelo?.estado === 'baixando' && modelo.pct !== undefined && modelo.pct > 0;
      trilho.hidden = !baixando;
      if (baixando && modelo?.pct !== undefined) barra.style.width = `${Math.min(100, Math.max(0, modelo.pct))}%`;
    };
    atualizarModelo();
    return caixa;
  }

  function rotulo(texto2: string): HTMLElement {
    return h('div', { class: 'ms-rot' }, texto2);
  }

  function botaoFechar(): HTMLButtonElement {
    return h('button', { class: 'ms-x', type: 'button', 'aria-label': 'Fechar', title: 'Fechar (Esc)', onclick: fechar }, icone('x'));
  }

  function topo(texto2: string): HTMLElement {
    return h('div', { class: 'ms-topo' }, rotulo(texto2), botaoFechar());
  }

  function desenharPedindo(): void {
    limparDesenho();
    mostrar(
      null,
      topo('Fale'),
      h('div', { class: 'ms-frase', lang: 'en' }, texto),
      h('p', { class: 'ms-msg', role: 'status' }, 'Ligando o microfone. Se o sistema perguntar, permita o acesso.'),
    );
  }

  function desenharGravando(): void {
    limparDesenho();
    const barras = Array.from({ length: BARRAS }, () => {
      const b = h('span', { class: 'ms-b' });
      b.style.height = `${ALTURA_MIN_PX}px`;
      return b;
    });
    const niveis: number[] = new Array<number>(BARRAS).fill(0);
    const tempo = h('span', { class: 'ms-tempo' }, textoTempo(0));
    const parar = h(
      'button',
      { class: 'ms-parar', type: 'button', 'aria-label': 'Parar e ver o resultado', title: 'Parar', onclick: () => void terminar() },
      h('span', { class: 'ms-quad' }),
    );
    mostrar(
      parar,
      topo('Fale'),
      h('div', { class: 'ms-frase', lang: 'en' }, texto),
      h('div', { class: 'ms-onda', 'aria-hidden': 'true' }, ...barras),
      linhaModelo(),
      h('span', { class: 'so-leitor', role: 'status' }, 'Gravando. Fale agora e toque em parar quando terminar.'),
      h(
        'div',
        { class: 'ms-rodape' },
        h('div', { class: 'ms-rec' }, h('span', { class: 'ms-ponto', 'aria-hidden': 'true' }), h('b', null, 'Gravando'), tempo),
        parar,
      ),
    );
    // mostrar() limpa os ganchos do desenho anterior; os deste entram depois.
    let ultimoTexto = tempo.textContent;
    aoQuadro = (nivel, segundos) => {
      niveis.shift();
      niveis.push(nivel);
      niveis.forEach((n, i) => {
        const b = barras[i];
        if (b) b.style.height = `${nivelParaAltura(n).toFixed(1)}px`;
      });
      const t = textoTempo(segundos);
      if (t !== ultimoTexto) {
        ultimoTexto = t;
        tempo.textContent = t;
      }
    };
  }

  function desenharProcessando(): void {
    limparDesenho();
    mostrar(
      null,
      topo('Resultado'),
      h('div', { class: 'ms-frase', lang: 'en' }, texto),
      h(
        'div',
        { class: 'ms-espera', role: 'status' },
        h('span', { class: 'ms-giro', 'aria-hidden': 'true' }),
        h('span', null, 'Ouvindo o que você falou...'),
      ),
      linhaModelo(),
    );
  }

  function desenharAviso(a: AvisoMicrofone): void {
    limparDesenho();
    const tentarDeNovo = h(
      'button',
      { class: 'ms-btn ms-pri', type: 'button', onclick: () => void tentar() },
      icone('mic'),
      h('span', null, 'Tentar de novo'),
    );
    const fecharBtn = h('button', { class: 'ms-btn ms-sec', type: 'button', onclick: fechar }, h('span', null, 'Fechar'));
    mostrar(
      tentarDeNovo,
      topo('Microfone'),
      h('div', { class: 'ms-aviso', role: 'alert' }, icone('alerta'), h('b', null, a.titulo), h('p', null, a.texto)),
      h('div', { class: 'ms-acoes' }, fecharBtn, tentarDeNovo),
    );
  }

  function desenharResultado(c: Comparacao): void {
    limparDesenho();
    const chips = c.palavras.map((p) => {
      const ok = p.estado === 'certa';
      const chip = h(
        'span',
        { class: ok ? 'ms-chip certa' : 'ms-chip errada', lang: 'en' },
        p.texto,
        h('span', { class: 'so-leitor' }, ok ? ' (certa)' : p.estado === 'faltou' ? ' (não ouvi)' : ` (ouvi ${p.ouvido ?? ''})`),
      );
      const nota = ok ? null : h('small', { class: 'ms-ouvi', 'aria-hidden': 'true' }, p.estado === 'faltou' ? 'não ouvi' : `ouvi: ${p.ouvido ?? ''}`);
      return h('span', { class: 'ms-p', role: 'listitem' }, chip, nota);
    });
    const dicas = dicasDaFala(
      c.palavras.filter((p) => p.estado !== 'certa'),
      3,
      opcoes.dicaDoTutor,
    );
    const ouvirBtn = h(
      'button',
      { class: 'ms-btn ms-sec', type: 'button', onclick: () => void alternar(idAudio, texto) },
      icone('spk'),
      h('span', null, 'Ouvir de novo'),
    );
    const tentarBtn = h(
      'button',
      { class: 'ms-btn ms-pri', type: 'button', onclick: () => void tentar() },
      icone('mic'),
      h('span', null, 'Tentar de novo'),
    );
    mostrar(
      tentarBtn,
      topo('Resultado'),
      h(
        'div',
        { class: 'ms-nota' },
        h('b', null, notaDe(c)),
        h('span', null, legendaDaNota(c.certas, c.total)),
      ),
      h('div', { class: 'ms-chips', role: 'list', 'aria-label': 'Palavra por palavra' }, ...chips),
      c.extras.length > 0 ? h('p', { class: 'ms-extras' }, `Também ouvi: ${c.extras.join(' ')}`) : null,
      dicas.length > 0 ? h('div', { class: 'ms-dicas' }, ...dicas.map((d) => h('div', { class: 'ms-dica' }, h('b', null, `${d.palavra}: `), d.texto))) : null,
      h('div', { class: 'ms-acoes' }, ouvirBtn, tentarBtn),
    );
    // O "Ouvir de novo" vira "Parar" enquanto a frase toca.
    const svg = ouvirBtn.querySelector('svg');
    const texto2 = ouvirBtn.querySelector('span');
    aoDesenhar.push(
      player.aoMudar((id) => {
        const toca = id === idAudio;
        if (svg) trocarIcone(svg, toca ? 'stop' : 'spk');
        if (texto2) texto2.textContent = toca ? 'Parar' : 'Ouvir de novo';
        ouvirBtn.classList.toggle('tocando', toca);
      }),
    );
  }

  async function tentar(): Promise<void> {
    const minha = ++tentativa;
    gravacao?.cancelar();
    gravacao = null;
    player.parar();
    desenharPedindo();

    const perm = await api.fala.pedirMicrofone().catch(() => 'indisponivel' as const);
    if (fechado || minha !== tentativa) return;
    if (perm !== 'liberado') {
      desenharAviso(avisoDePermissao(perm, player.plataforma));
      return;
    }
    // Já esquenta o modelo enquanto o aluno fala (a primeira vez baixa uns 80 MB).
    void api.fala
      .preparar()
      .then((s) => {
        if (fechado) return;
        modelo = s;
        atualizarModelo?.();
      })
      .catch(() => undefined);

    try {
      const g = await iniciarGravacao({
        aoQuadro: (q) => aoQuadro?.(q.nivel, q.segundos),
        aoLimite: () => {
          if (!fechado && minha === tentativa) void terminar();
        },
      });
      if (fechado || minha !== tentativa) {
        g.cancelar();
        return;
      }
      gravacao = g;
      desenharGravando();
    } catch (e) {
      if (fechado || minha !== tentativa) return;
      const motivo = e instanceof ErroGravacao ? e.motivo : 'falhou';
      if (motivo === 'negado') desenharAviso(avisoDePermissao('negado', player.plataforma));
      else if (motivo === 'sem-microfone') desenharAviso(avisoDePermissao('indisponivel', player.plataforma));
      else desenharAviso({ titulo: 'Não consegui gravar', texto: 'O microfone não respondeu. Confira se outro app não está usando e tente de novo.' });
    }
  }

  async function terminar(): Promise<void> {
    const g = gravacao;
    if (!g) return;
    gravacao = null;
    const minha = tentativa;
    const amostras = g.parar();
    if (amostras.length < TAXA_FALA * MINIMO_S) {
      desenharAviso({ titulo: 'Gravação curta demais', texto: 'Toque no vermelho só depois de falar a frase inteira.' });
      return;
    }
    desenharProcessando();
    const r = await api.fala
      .reconhecer(amostras)
      .catch(() => ({ ok: false as const, mensagem: 'Não consegui reconhecer a fala agora. Tente de novo.' }));
    if (fechado || minha !== tentativa) return;
    if (!r.ok) {
      desenharAviso({ titulo: 'Não consegui avaliar', texto: r.mensagem });
      return;
    }
    const c = compararFala(texto, r.texto);
    if (c.vazio || c.total === 0) {
      desenharAviso({ titulo: 'Não ouvi sua voz', texto: 'Chegue mais perto do microfone, fale um pouco mais alto e tente de novo.' });
      return;
    }
    desenharResultado(c);
  }

  function aoTeclar(e: KeyboardEvent): void {
    if (e.key === 'Escape') {
      // O Esc fecha só o painel, não a janela do chat.
      e.stopImmediatePropagation();
      e.preventDefault();
      fechar();
      return;
    }
    if (e.key !== 'Tab') return;
    const foco = [...sheet.querySelectorAll<HTMLElement>('button:not([disabled])')];
    if (foco.length === 0) {
      e.preventDefault();
      return;
    }
    const primeiro = foco[0] as HTMLElement;
    const ultimo = foco[foco.length - 1] as HTMLElement;
    const ativo = document.activeElement;
    if (e.shiftKey && (ativo === primeiro || ativo === sheet)) {
      e.preventDefault();
      ultimo.focus();
    } else if (!e.shiftKey && ativo === ultimo) {
      e.preventDefault();
      primeiro.focus();
    }
  }

  // Janela escondida (bandeja, Esc no app): não deixa o microfone ligado.
  function aoMudarVisibilidade(): void {
    if (document.hidden && gravacao) fechar();
  }

  const desassinarStatus = api.fala.aoMudarStatus((s) => {
    modelo = s;
    atualizarModelo?.();
  });

  function fechar(): void {
    if (fechado) return;
    fechado = true;
    tentativa++;
    gravacao?.cancelar();
    gravacao = null;
    limparDesenho();
    desassinarStatus();
    window.removeEventListener('keydown', aoTeclar, true);
    document.removeEventListener('visibilitychange', aoMudarVisibilidade);
    if (player.tocandoId === idAudio) player.parar();
    veu.remove();
    botao.classList.remove('on');
    botao.setAttribute('aria-expanded', 'false');
    if (sessaoAtual === sessao) sessaoAtual = null;
    if (botao.isConnected) botao.focus({ preventScroll: true });
  }

  const sessao: Sessao = { fechar };
  sessaoAtual = sessao;
  botao.classList.add('on');
  botao.setAttribute('aria-expanded', 'true');
  window.addEventListener('keydown', aoTeclar, true);
  document.addEventListener('visibilitychange', aoMudarVisibilidade);
  raiz.append(veu);
  void tentar();
}
