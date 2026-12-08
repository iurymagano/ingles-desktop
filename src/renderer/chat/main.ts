import '../comum/base.css';
import './chat.css';
import { textoEtiquetaVoz } from '../../shared/rotulos';
import type { StatusVoz } from '../../shared/tipos';
import { api } from '../comum/api';
import { player } from '../comum/audio';
import { h } from '../comum/dom';
import { icone } from '../comum/icones';
import { estado } from '../comum/estado';
import { criarAbaChat } from './aba-chat';
import { criarAbaPalavras } from './aba-palavras';
import { palavras } from './palavras-store';

type Aba = 'chat' | 'palavras';

async function iniciar(): Promise<void> {
  const raiz = document.getElementById('app');
  if (!raiz) return;

  const abaChat = criarAbaChat();
  const abaPalavras = criarAbaPalavras();
  // Atalho global com texto copiado: assina logo, antes de qualquer espera, e guarda o aviso se a tela ainda monta.
  let montada = false;
  let adiado: string | null = null;
  const explicarAgora = (texto: string): void => {
    irPara('chat');
    abaChat.explicar(texto);
  };
  api.atalho.aoExplicar((texto) => {
    if (montada) explicarAgora(texto);
    else adiado = texto;
  });

  // ---- cabeçalho: marca, abas, interruptor da bolinha e fechar (área arrastável) ----
  const tabChat = h('button', { class: 'tab on', type: 'button', role: 'tab', id: 'tab-chat', 'aria-selected': 'true', 'aria-controls': 'aba-chat' }, 'Chat');
  const tabPalavras = h('button', { class: 'tab', type: 'button', role: 'tab', id: 'tab-palavras', 'aria-selected': 'false', 'aria-controls': 'aba-palavras', tabindex: '-1' }, 'Palavras');
  const abas = h('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Seções' }, tabChat, tabPalavras);
  const bolinha = h(
    'button',
    { class: 'tog', type: 'button', role: 'switch', 'aria-checked': 'false', 'aria-label': 'Modo bolinha', title: 'Modo bolinha: esconde o chat e deixa só uma bolinha na tela' },
    h('span', null, 'Bolinha'),
    h('span', { class: 'sw-ui' }),
  );
  const fechar = h('button', { class: 'x', type: 'button', 'aria-label': 'Fechar', title: 'Fechar (Esc)' }, icone('x'));
  const cab = h('header', { class: 'cab' }, h('div', { class: 'grip' }), abas, h('div', { class: 'espaco' }), bolinha, fechar);

  const rodape = h('div', { class: 'rodape', role: 'status', 'aria-live': 'off' });
  const janela = h('div', { class: 'janela' }, cab, abaChat.el, abaPalavras.el, rodape);
  raiz.append(janela);

  function irPara(aba: Aba): void {
    const chat = aba === 'chat';
    tabChat.classList.toggle('on', chat);
    tabPalavras.classList.toggle('on', !chat);
    tabChat.setAttribute('aria-selected', String(chat));
    tabPalavras.setAttribute('aria-selected', String(!chat));
    tabChat.tabIndex = chat ? 0 : -1;
    tabPalavras.tabIndex = chat ? -1 : 0;
    abaChat.el.hidden = !chat;
    if (chat) {
      abaPalavras.desativar();
      abaChat.focar();
    } else {
      abaPalavras.ativar();
    }
  }
  tabChat.addEventListener('click', () => irPara('chat'));
  tabPalavras.addEventListener('click', () => irPara('palavras'));
  abas.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      const paraPalavras = tabChat.classList.contains('on');
      irPara(paraPalavras ? 'palavras' : 'chat');
      (paraPalavras ? tabPalavras : tabChat).focus();
    }
  });

  bolinha.addEventListener('click', () => {
    const ligar = bolinha.getAttribute('aria-checked') !== 'true';
    void api.estado.definirBolinha(ligar);
  });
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
    if (!abaChat.el.hidden) abaChat.focar();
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

  estado.aoMudar((e) => {
    bolinha.setAttribute('aria-checked', String(e.modoBolinha));
  });
  await Promise.all([estado.iniciar(), palavras.iniciar()]);
  irPara('chat');

  montada = true;
  // Chat criado pelo atalho já com texto copiado: o texto espera no main até a tela terminar de montar.
  const pendente = adiado ?? (await api.atalho.pegarPendente());
  if (pendente) explicarAgora(pendente);
}

void iniciar();
