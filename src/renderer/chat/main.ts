import '../comum/base.css';
import './chat.css';
import { textoEtiquetaVoz } from '../../shared/rotulos';
import type { StatusVoz } from '../../shared/tipos';
import { api } from '../comum/api';
import { player } from '../comum/audio';
import { fecharMicrofone } from '../comum/controle-microfone';
import { pararLoopAtual } from '../comum/controle-repetir';
import { h } from '../comum/dom';
import { icone } from '../comum/icones';
import { estado } from '../comum/estado';
import { criarAbaChat } from './aba-chat';
import { criarAbaConversa } from './aba-conversa';
import { criarAbaPalavras } from './aba-palavras';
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

  const rodape = h('div', { class: 'rodape', role: 'status', 'aria-live': 'off' });
  const janela = h('div', { class: 'janela' }, cab, abaChat.el, abaConversa.el, abaPalavras.el, rodape);
  raiz.append(janela);

  let atual: Aba = 'chat';
  function irPara(aba: Aba): void {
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
    if (atual === 'chat') abaChat.focar();
    else if (atual === 'conversa') abaConversa.focar();
  });

  // ---- etiqueta discreta de voz ----
  let statusVoz: StatusVoz | null = null;
  const pintarRodape = () => {
    rodape.textContent = textoEtiquetaVoz(statusVoz, player.motor) ?? '';
  };
  api.voz.aoMudarStatus((s) => {
    statusVoz = s;
    pintarRodape();
  });
  player.aoMudarMotor(pintarRodape);
  const config = await api.config.obter();
  if (config.ultimoMotorVoz) {
    // Mostra o último motor usado numa sessão anterior até a primeira fala desta.
    rodape.textContent = textoEtiquetaVoz(null, config.ultimoMotorVoz) ?? '';
  }

  await Promise.all([estado.iniciar(), palavras.iniciar(), prefs.iniciar()]);
  irPara('chat');

  montada = true;
  // Chat criado pelo atalho já com texto copiado: o texto espera no main até a tela terminar de montar.
  const pendente = adiado ?? (await api.atalho.pegarPendente());
  if (pendente) explicarAgora(pendente);
}

void iniciar();
