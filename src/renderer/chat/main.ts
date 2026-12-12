import '../comum/base.css';
import './chat.css';
import '../comum/conta.css';
import { TEXTO_SESSAO_ACABOU } from '../../shared/conta-fluxos';
import { textoContador } from '../../shared/conta-textos';
import { textoEtiquetaVoz } from '../../shared/rotulos';
import type { StatusVoz } from '../../shared/tipos';
import { api } from '../comum/api';
import { player } from '../comum/audio';
import { conta } from '../comum/conta-store';
import { fecharMicrofone } from '../comum/controle-microfone';
import { pararLoopAtual } from '../comum/controle-repetir';
import { h } from '../comum/dom';
import { icone } from '../comum/icones';
import { estado } from '../comum/estado';
import { criarAbaChat } from './aba-chat';
import { criarAbaConversa } from './aba-conversa';
import { criarAbaPalavras } from './aba-palavras';
import { criarFaixaAtualizacao } from './faixa-atualizacao';
import { abrirFolhaDePlanos, fecharFolhaDePlanos } from './folha-planos';
import { registrarNavegacao } from './navegacao';
import { criarPainelEntrar } from './painel-entrar';
import { criarPainelPagamento, pagamento } from './painel-pagamento';
import { palavras } from './palavras-store';
import { prefs } from './prefs-store';

type Aba = 'chat' | 'conversa' | 'palavras';
const ORDEM: readonly Aba[] = ['chat', 'conversa', 'palavras'];

async function iniciar(): Promise<void> {
  const raiz = document.getElementById('app');
  if (!raiz) return;

  const abaChat = criarAbaChat();
  const abaConversa = criarAbaConversa();
  const abaPalavras = criarAbaPalavras();
  // Atalho global com texto copiado: assina logo, antes de qualquer espera, e guarda o aviso se a tela ainda monta.
  let montada = false;
  let adiado: string | null = null;
  const explicarAgora = (texto: string): void => {
    // O atalho vale de qualquer aba: some o treino/loop que estava aberto e volta para o Chat.
    fecharMicrofone();
    pararLoopAtual();
    irPara('chat');
    abaChat.explicar(texto);
  };
  api.atalho.aoExplicar((texto) => {
    if (montada) explicarAgora(texto);
    else adiado = texto;
  });

  // ---- cabeçalho: marca, abas, minimizar para a bolinha e fechar (área arrastável) ----
  const rotulos: Record<Aba, string> = { chat: 'Chat', conversa: 'Conversa', palavras: 'Palavras' };
  const tabs = Object.fromEntries(
    ORDEM.map((aba) => [
      aba,
      h('button', { class: 'tab', type: 'button', role: 'tab', id: `tab-${aba}`, 'aria-selected': 'false', 'aria-controls': `aba-${aba}`, tabindex: '-1' }, rotulos[aba]),
    ]),
  ) as Record<Aba, HTMLButtonElement>;
  const abas = h('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Seções' }, ...ORDEM.map((aba) => tabs[aba]));
  const minimizar = h('button', { class: 'x', type: 'button', 'aria-label': 'Minimizar para a bolinha', title: 'Minimizar para a bolinha' }, icone('min'));
  const fechar = h('button', { class: 'x', type: 'button', 'aria-label': 'Fechar', title: 'Fechar (Esc)' }, icone('x'));
  const cab = h('header', { class: 'cab' }, h('div', { class: 'grip' }), abas, h('div', { class: 'espaco' }), minimizar, fechar);

  // Rodapé: "Faltam 2 pedidos hoje" à esquerda (só no plano Grátis) e a etiqueta de voz à direita.
  const contador = h('span', { class: 'pedidos-hoje', hidden: true });
  const etiquetaVoz = h('span', { class: 'voz' });
  const rodape = h('div', { class: 'rodape', role: 'status', 'aria-live': 'off' }, contador, etiquetaVoz);
  const faixa = criarFaixaAtualizacao();
  // Entrar e Pagamento: painéis que tomam o lugar da aba (cabeçalho e abas continuam).
  const hostPainel = h('section', { class: 'aba', role: 'tabpanel', 'aria-label': 'Chat', hidden: true });
  const janela = h('div', { class: 'janela' }, cab, faixa.el, hostPainel, abaChat.el, abaConversa.el, abaPalavras.el, rodape);
  raiz.append(janela);

  let atual: Aba = 'chat';
  let painel: { tipo: 'entrar' | 'pagamento'; destruir: () => void } | null = null;
  let textoDoContador: string | null = null;
  // O contador do Grátis não aparece sobre o "Confirmando pagamento…": ali a pessoa já está assinando.
  function pintarContador(): void {
    const mostrar = textoDoContador !== null && painel?.tipo !== 'pagamento';
    contador.textContent = mostrar ? textoDoContador : '';
    contador.hidden = !mostrar;
  }
  function fecharPainel(): void {
    if (!painel) return;
    painel.destruir();
    painel = null;
    hostPainel.replaceChildren();
    hostPainel.hidden = true;
    pintarContador();
  }
  function mostrarPainel(tipo: 'entrar' | 'pagamento', p: { el: HTMLElement; focar: () => void; destruir: () => void }): void {
    fecharFolhaDePlanos();
    if (atual !== 'chat') irPara('chat');
    fecharPainel();
    painel = { tipo, destruir: p.destruir };
    pintarContador();
    hostPainel.replaceChildren(p.el);
    hostPainel.hidden = false;
    abaChat.el.hidden = true;
    abaConversa.el.hidden = true;
    abaPalavras.desativar();
    p.focar();
  }
  function mostrarEntrar(aviso?: string): void {
    if (conta.dados?.logada) return;
    const p = criarPainelEntrar({
      ...(aviso ? { aviso } : {}),
      aoVoltar: () => irPara(atual),
      aoEntrar: (e) => {
        conta.usar(e);
        irPara('chat');
      },
      aoUsarChave: () => void api.estado.abrirPreferencias('chave'),
    });
    mostrarPainel('entrar', p);
  }
  function mostrarPagamento(): void {
    mostrarPainel(
      'pagamento',
      criarPainelPagamento({ aoVoltar: () => irPara('chat'), aoContinuar: () => irPara('chat') }),
    );
  }
  function abrirPlanos(abridor: HTMLElement | null): void {
    const dados = conta.dados;
    if (!dados?.logada || !dados.conta) {
      mostrarEntrar();
      return;
    }
    abrirFolhaDePlanos({
      raiz: janela,
      planoAtual: dados.conta.plano,
      abridor,
      aoAbrirStripe: () => {
        pagamento.iniciar();
        mostrarPagamento();
      },
    });
  }
  registrarNavegacao({ abrirPlanos, entrar: () => mostrarEntrar() });

  function irPara(aba: Aba): void {
    fecharPainel();
    atual = aba;
    for (const a of ORDEM) {
      const ativa = a === aba;
      tabs[a].classList.toggle('on', ativa);
      tabs[a].setAttribute('aria-selected', String(ativa));
      tabs[a].tabIndex = ativa ? 0 : -1;
    }
    abaChat.el.hidden = aba !== 'chat';
    abaConversa.el.hidden = aba !== 'conversa';
    if (aba === 'palavras') abaPalavras.ativar();
    else abaPalavras.desativar();
    if (aba === 'chat') abaChat.focar();
    if (aba === 'conversa') abaConversa.focar();
  }
  for (const aba of ORDEM) tabs[aba].addEventListener('click', () => irPara(aba));
  abas.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      const passo = e.key === 'ArrowRight' ? 1 : -1;
      const proxima = ORDEM[(ORDEM.indexOf(atual) + passo + ORDEM.length) % ORDEM.length] ?? 'chat';
      irPara(proxima);
      tabs[proxima].focus();
    }
  });

  minimizar.addEventListener('click', () => void api.estado.definirBolinha(true));
  fechar.addEventListener('click', () => void api.estado.fecharChat());

  // Atalhos dentro da janela: Esc fecha, Cmd/Ctrl+vírgula abre as Preferências.
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !e.isComposing) {
      void api.estado.fecharChat();
    } else if ((e.metaKey || e.ctrlKey) && e.key === ',') {
      e.preventDefault();
      void api.estado.abrirPreferencias();
    }
  });
  window.addEventListener('focus', () => {
    if (!painel) {
      if (atual === 'chat') abaChat.focar();
      else if (atual === 'conversa') abaConversa.focar();
    }
    // Quem pagou na Stripe volta para cá: lê a conta de novo (a leitura só repete se a última já ficou velha).
    if (pagamento.ativo) void pagamento.verificarAgora();
    else void conta.atualizarSeVelho();
  });

  // ---- etiqueta discreta de voz ----
  let statusVoz: StatusVoz | null = null;
  const pintarRodape = () => {
    etiquetaVoz.textContent = textoEtiquetaVoz(statusVoz, player.motor) ?? '';
  };
  api.voz.aoMudarStatus((s) => {
    statusVoz = s;
    pintarRodape();
  });
  player.aoMudarMotor(pintarRodape);
  const config = await api.config.obter();
  if (config.ultimoMotorVoz) {
    // Mostra o último motor usado numa sessão anterior até a primeira fala desta.
    etiquetaVoz.textContent = textoEtiquetaVoz(null, config.ultimoMotorVoz) ?? '';
  }

  // ---- conta: acesso do chat, contador de pedidos, sessão que acabou e telas pedidas por outras janelas ----
  conta.aoMudar((e) => {
    abaChat.definirAcesso(e.modo === 'sem-conta');
    textoDoContador = e.modo === 'conta' && e.conta ? textoContador(e.conta.plano, e.conta.uso) : null;
    pintarContador();
    if (!e.logada) {
      fecharFolhaDePlanos();
      pagamento.parar();
      if (painel?.tipo === 'pagamento') irPara(atual);
    }
  });
  conta.aoSessaoAcabar(() => {
    if (conta.dados?.modo === 'sem-conta') mostrarEntrar(TEXTO_SESSAO_ACABOU);
  });
  // Quando o pagamento passa com o chat fora da tela de pagamento (a pessoa voltou ao chat), mostra o sucesso.
  pagamento.aoMudar((fase) => {
    if (fase === 'sucesso' && painel?.tipo !== 'pagamento') mostrarPagamento();
  });
  async function consumirTela(): Promise<void> {
    const tela = await api.estado.telaChatPendente();
    if (tela === 'entrar') mostrarEntrar();
  }
  api.estado.aoPedirTelaChat(() => void consumirTela());

  await Promise.all([estado.iniciar(), palavras.iniciar(), prefs.iniciar(), conta.iniciar()]);
  irPara('chat');
  await consumirTela();

  montada = true;
  // Chat criado pelo atalho já com texto copiado: o texto espera no main até a tela terminar de montar.
  const pendente = adiado ?? (await api.atalho.pegarPendente());
  if (pendente) explicarAgora(pendente);
}

void iniciar();
