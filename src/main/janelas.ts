import { release } from 'node:os';
import { join } from 'node:path';
import { BrowserWindow, type BrowserWindowConstructorOptions, type Rectangle, app, screen } from 'electron';
import type { EstadoApp, MaterialJanela, SecaoPrefs, TelaChat } from '../shared/tipos';
import { CANAL } from '../shared/canais';
import type { ConfigMain } from './config';
import type { ArmazemJanelas } from './estado-janelas';
import {
  TAMANHO_BOLINHA,
  TAMANHO_CHAT,
  ficarDentro,
  posicaoPadraoBolinha,
  posicaoPadraoChat,
  posicaoSeVisivel,
} from './geometria';
import { materialDaJanela } from './material';

type Pagina = 'chat' | 'orbe' | 'prefs';

interface Deps {
  config: ConfigMain;
  armazem: ArmazemJanelas;
  /** Caminho do script de preload já compilado. */
  preload: string;
  /** Pasta dos HTMLs compilados do renderer. */
  pastaRenderer: string;
  /** URL do servidor de desenvolvimento (electron-vite dev), se houver. */
  urlDev?: string | undefined;
  /** Só os testes: janelas sem roubar o foco do computador de quem está rodando. */
  modoTeste?: boolean;
  /**
   * Só os testes (INGLES_TESTE_OCULTO=1): as janelas nascem fora da tela, sem foco e sem ficar por cima,
   * para o e2e e os prints rodarem sem aparecer nem atrapalhar quem está usando o computador.
   */
  modoOculto?: boolean;
}

/** Onde as janelas ficam no modo oculto: longe de qualquer monitor. */
export const POSICAO_OCULTA = -20000;

/** Cuida das três janelas (chat, bolinha, preferências) e dos dois interruptores. */
export class Janelas {
  private chat: BrowserWindow | null = null;
  private orbe: BrowserWindow | null = null;
  private prefs: BrowserWindow | null = null;
  /** Seção que o último pedido de abrir as Preferências quer ver; a tela pega ao montar. */
  private secaoPrefs: SecaoPrefs | null = null;
  /** Tela do chat que o último pedido quer ver (ex.: Entrar); o chat pega ao montar ou quando avisado. */
  private telaChat: TelaChat | null = null;
  private saindo = false;
  private ouvintes = new Set<() => void>();
  private modoBolinhaAtual: boolean;
  private sempreNoTopoAtual: boolean;
  /** Modo oculto: onde a janela estaria (a de verdade está fora da tela) e se ela estaria por cima. */
  private readonly posicaoLogica = new WeakMap<BrowserWindow, { x: number; y: number }>();
  private readonly noTopoLogico = new WeakMap<BrowserWindow, boolean>();

  constructor(private readonly d: Deps) {
    this.modoBolinhaAtual = d.armazem.dados.modoBolinha;
    this.sempreNoTopoAtual = d.armazem.dados.sempreNoTopo;
  }

  // ---------- estado ----------

  get modoBolinha(): boolean {
    return this.modoBolinhaAtual;
  }
  get sempreNoTopo(): boolean {
    return this.sempreNoTopoAtual;
  }
  get janelaChat(): BrowserWindow | null {
    return this.chat && !this.chat.isDestroyed() ? this.chat : null;
  }
  get janelaOrbe(): BrowserWindow | null {
    return this.orbe && !this.orbe.isDestroyed() ? this.orbe : null;
  }
  get janelaPrefs(): BrowserWindow | null {
    return this.prefs && !this.prefs.isDestroyed() ? this.prefs : null;
  }

  private get oculto(): boolean {
    return this.d.modoOculto === true;
  }

  /** Posição e tamanho da janela como o usuário as veria (no modo oculto, a posição não é a de fora da tela). */
  limites(w: BrowserWindow): Rectangle {
    const real = w.getBounds();
    const logica = this.oculto ? this.posicaoLogica.get(w) : undefined;
    return logica ? { ...real, ...logica } : real;
  }

  /** A janela está por cima das outras? (no modo oculto ela nunca fica; aqui vale o que o app pediu) */
  noTopoDe(w: BrowserWindow): boolean {
    return this.oculto ? (this.noTopoLogico.get(w) ?? false) : w.isAlwaysOnTop();
  }

  material(): MaterialJanela {
    return materialDaJanela(process.platform, this.d.config.fundoSolido, release());
  }

  estado(): EstadoApp {
    return {
      modoBolinha: this.modoBolinhaAtual,
      sempreNoTopo: this.sempreNoTopoAtual,
      plataforma: process.platform,
      material: this.material(),
    };
  }

  /** Avisa a bandeja (menu) e as telas de que algo mudou. */
  aoMudar(cb: () => void): void {
    this.ouvintes.add(cb);
  }

  private notificar(): void {
    for (const cb of this.ouvintes) cb();
    this.enviarParaTodas(CANAL.estadoMudou, this.estado());
  }

  enviarParaTodas(canal: string, payload: unknown): void {
    for (const w of [this.janelaChat, this.janelaOrbe, this.janelaPrefs]) {
      if (w && !w.webContents.isDestroyed()) w.webContents.send(canal, payload);
    }
  }

  /** Marca que o app está fechando de verdade (senão fechar o chat só o esconde). */
  prepararSaida(): void {
    this.saindo = true;
  }

  // ---------- ações ----------

  abrirChat(tela?: TelaChat): void {
    if (tela) {
      this.telaChat = tela;
      const w = this.janelaChat;
      // Chat ainda carregando: a tela pega o pedido ao montar. Já carregado: só um aviso para ele buscar.
      if (w && !w.webContents.isLoading()) w.webContents.send(CANAL.chatIrPara);
    }
    if (this.modoBolinhaAtual) {
      this.definirBolinha(false);
      return;
    }
    this.mostrarChat();
  }

  alternarChat(): void {
    if (this.modoBolinhaAtual) {
      this.definirBolinha(false);
      return;
    }
    const w = this.janelaChat;
    if (w && w.isVisible() && w.isFocused()) this.esconderChat();
    else this.mostrarChat();
  }

  fecharChat(): void {
    this.esconderChat();
  }

  definirBolinha(ligada: boolean): void {
    if (ligada === this.modoBolinhaAtual) return;
    this.modoBolinhaAtual = ligada;
    this.d.armazem.atualizar({ modoBolinha: ligada }, true);
    if (ligada) {
      this.esconderChat();
      this.mostrarOrbe();
    } else {
      this.esconderOrbe();
      this.mostrarChat();
    }
    this.notificar();
  }

  /** Abertura do app: mostra o chat, ou a bolinha se foi assim que o app foi fechado. */
  iniciar(): void {
    if (this.modoBolinhaAtual) this.mostrarOrbe();
    else this.mostrarChat();
  }

  definirSempreNoTopo(ligado: boolean): void {
    this.sempreNoTopoAtual = ligado;
    this.d.armazem.atualizar({ sempreNoTopo: ligado }, true);
    const w = this.janelaChat;
    if (w) this.aplicarNivel(w, ligado);
    this.notificar();
  }

  /** Aplica o fundo escolhido nas Preferências: recria o chat para trocar a transparência. */
  recriarChatSeNecessario(): void {
    const w = this.janelaChat;
    if (!w) return;
    const visivel = w.isVisible();
    this.chat = null;
    w.destroy();
    if (visivel && !this.modoBolinhaAtual) this.mostrarChat();
    this.notificar();
  }

  /** A tela do chat que o pedido de abrir deixou esperando; pegar limpa o pedido. */
  pegarTelaChat(): TelaChat | null {
    const tela = this.telaChat;
    this.telaChat = null;
    return tela;
  }

  /** A seção que o pedido de abrir deixou esperando; pegar limpa o pedido. */
  pegarSecaoPrefs(): SecaoPrefs | null {
    const secao = this.secaoPrefs;
    this.secaoPrefs = null;
    return secao;
  }

  abrirPreferencias(secao?: SecaoPrefs): void {
    const existente = this.janelaPrefs;
    if (existente) {
      if (secao && !existente.webContents.isDestroyed()) existente.webContents.send(CANAL.prefsIrPara, secao);
      if (this.d.modoTeste) {
        existente.showInactive();
      } else {
        existente.show();
        existente.focus();
      }
      return;
    }
    this.secaoPrefs = secao ?? null;
    const w = new BrowserWindow(
      this.paraTeste({
        width: 480,
        height: 700,
        minWidth: 420,
        minHeight: 520,
        show: false,
        title: 'Preferências',
        backgroundColor: '#131316',
        fullscreenable: false,
        minimizable: false,
        maximizable: false,
        alwaysOnTop: true,
        webPreferences: this.prefsWeb(),
      }),
    );
    this.prefs = w;
    this.registrarOculta(w, { x: 0, y: 0 }, true);
    this.endurecer(w);
    w.setMenuBarVisibility(false);
    w.once('ready-to-show', () => {
      if (!this.d.modoTeste) {
        w.show();
        this.focarApp();
      } else {
        w.showInactive();
      }
    });
    w.on('closed', () => {
      if (this.prefs === w) this.prefs = null;
    });
    void this.carregar(w, 'prefs');
  }

  // ---------- chat ----------

  private mostrarChat(): void {
    let w = this.janelaChat;
    if (!w) w = this.criarChat();
    if (w.webContents.isLoading() && !w.isVisible()) {
      w.once('ready-to-show', () => this.exibir(w));
      return;
    }
    this.exibir(w);
  }

  private exibir(w: BrowserWindow): void {
    if (w.isDestroyed()) return;
    if (this.d.modoTeste) w.showInactive();
    else w.show();
    if (!this.d.modoTeste) {
      w.focus();
      this.focarApp();
    }
    w.webContents.send(CANAL.estadoMudou, this.estado());
  }

  private esconderChat(): void {
    this.janelaChat?.hide();
  }

  private criarChat(): BrowserWindow {
    const areas = screen.getAllDisplays().map((x) => x.workArea);
    const guardada = this.d.armazem.dados.chat;
    const visivel = guardada ? posicaoSeVisivel(guardada, areas) : null;
    const { width, height } = TAMANHO_CHAT;
    const inicial = visivel ?? { ...posicaoPadraoChat(screen.getPrimaryDisplay().workArea, width, height), width, height };

    const material = this.material();
    const transparente = material === 'vibrancy' || material === 'reserva';
    const opcoes: BrowserWindowConstructorOptions = {
      ...inicial,
      minWidth: 340,
      minHeight: 480,
      show: false,
      frame: false,
      title: 'Inglês Desktop',
      skipTaskbar: true,
      fullscreenable: false,
      maximizable: false,
      minimizable: false,
      alwaysOnTop: this.sempreNoTopoAtual,
      transparent: transparente,
      backgroundColor: transparente || material === 'acrylic' ? '#00000000' : '#101012',
      hasShadow: process.platform === 'darwin' || material === 'solido',
      webPreferences: this.webPreferencesComum(),
    };
    if (process.platform === 'darwin' && material === 'vibrancy') {
      opcoes.vibrancy = 'hud';
      opcoes.visualEffectState = 'active';
    }
    if (process.platform === 'win32' && material === 'acrylic') {
      opcoes.backgroundMaterial = 'acrylic';
    }
    const w = new BrowserWindow(this.paraTeste(opcoes));
    this.chat = w;
    this.registrarOculta(w, inicial, this.sempreNoTopoAtual);
    this.endurecer(w);
    this.aplicarNivel(w, this.sempreNoTopoAtual);
    this.esconderDockNoMac();

    const guardar = () => {
      if (w.isDestroyed() || w.isMinimized()) return;
      this.d.armazem.atualizar({ chat: this.limites(w) });
    };
    w.on('moved', guardar);
    w.on('resized', guardar);
    w.on('close', (e) => {
      if (!this.saindo) {
        e.preventDefault();
        w.hide();
      } else {
        this.d.armazem.gravar();
      }
    });
    w.on('closed', () => {
      if (this.chat === w) this.chat = null;
    });
    void this.carregar(w, 'chat');
    return w;
  }

  // ---------- bolinha ----------

  private mostrarOrbe(): void {
    let w = this.janelaOrbe;
    if (!w) w = this.criarOrbe();
    this.colocar(w, { ...this.posicaoBolinha(), width: TAMANHO_BOLINHA, height: TAMANHO_BOLINHA });
    if (w.webContents.isLoading()) {
      w.once('ready-to-show', () => w.showInactive());
    } else {
      w.showInactive();
    }
  }

  private esconderOrbe(): void {
    this.janelaOrbe?.hide();
  }

  private posicaoBolinha(): { x: number; y: number } {
    const guardada = this.d.armazem.dados.bolinha;
    const areas = screen.getAllDisplays().map((x) => x.workArea);
    if (guardada) {
      const r = { ...guardada, width: TAMANHO_BOLINHA, height: TAMANHO_BOLINHA };
      if (posicaoSeVisivel(r, areas)) return guardada;
    }
    return posicaoPadraoBolinha(screen.getPrimaryDisplay().workArea);
  }

  private criarOrbe(): BrowserWindow {
    const pos = this.posicaoBolinha();
    const w = new BrowserWindow(
      this.paraTeste({
        ...pos,
        width: TAMANHO_BOLINHA,
        height: TAMANHO_BOLINHA,
        show: false,
        frame: false,
        transparent: true,
        backgroundColor: '#00000000',
        hasShadow: process.platform === 'darwin',
        resizable: false,
        maximizable: false,
        minimizable: false,
        fullscreenable: false,
        skipTaskbar: true,
        alwaysOnTop: true,
        title: 'Inglês Desktop',
        webPreferences: this.webPreferencesComum(),
      }),
    );
    this.orbe = w;
    this.registrarOculta(w, pos, true);
    this.endurecer(w);
    // A bolinha fica sempre por cima, mesmo com "Sempre no topo" desligado no chat.
    this.aplicarNivel(w, true);
    this.esconderDockNoMac();
    w.on('closed', () => {
      if (this.orbe === w) this.orbe = null;
    });
    void this.carregar(w, 'orbe');
    return w;
  }

  /** Arrastar a bolinha: o renderer manda quanto o mouse andou. */
  moverBolinha(dx: number, dy: number): void {
    const w = this.janelaOrbe;
    if (!w) return;
    const b = this.limites(w);
    const area = screen.getDisplayMatching(b).workArea;
    const novo = ficarDentro({ x: b.x + dx, y: b.y + dy, width: TAMANHO_BOLINHA, height: TAMANHO_BOLINHA }, area);
    this.colocar(w, novo);
  }

  soltarBolinha(): void {
    const w = this.janelaOrbe;
    if (!w) return;
    const { x, y } = this.limites(w);
    this.d.armazem.atualizar({ bolinha: { x, y } }, true);
  }

  // ---------- utilidades ----------

  private aplicarNivel(w: BrowserWindow, noTopo: boolean): void {
    if (this.oculto) {
      // Modo oculto: nada de ficar por cima nem de aparecer em todos os espaços; só guarda o que foi pedido.
      this.noTopoLogico.set(w, noTopo);
      return;
    }
    if (noTopo) {
      w.setAlwaysOnTop(true, 'floating');
      if (process.platform === 'darwin') w.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    } else {
      w.setAlwaysOnTop(false);
      if (process.platform === 'darwin') w.setVisibleOnAllWorkspaces(false);
    }
    this.esconderDockNoMac();
  }

  /** `setVisibleOnAllWorkspaces` faz o ícone do Dock voltar no mac: esconde de novo. */
  private esconderDockNoMac(): void {
    if (process.platform === 'darwin') app.dock?.hide();
  }

  private focarApp(): void {
    if (process.platform === 'darwin' && !this.d.modoTeste) app.focus({ steal: true });
  }

  /** Move a janela; no modo oculto guarda o destino e deixa a de verdade fora da tela. */
  private colocar(w: BrowserWindow, r: Rectangle): void {
    if (this.oculto) {
      this.posicaoLogica.set(w, { x: r.x, y: r.y });
      w.setBounds({ ...r, x: POSICAO_OCULTA, y: POSICAO_OCULTA });
    } else {
      w.setBounds(r);
    }
  }

  /** Modo oculto: lembra onde a janela estaria e se ficaria por cima. */
  private registrarOculta(w: BrowserWindow, pos: { x: number; y: number }, noTopo: boolean): void {
    if (!this.oculto) return;
    this.posicaoLogica.set(w, { x: pos.x, y: pos.y });
    this.noTopoLogico.set(w, noTopo);
  }

  /**
   * Opções extras do modo oculto: fora da tela, sem foco, sem ficar por cima, sem item na barra de tarefas
   * e com o renderer sempre ativo (para o Playwright conseguir tirar print mesmo assim).
   */
  private paraTeste(opcoes: BrowserWindowConstructorOptions): BrowserWindowConstructorOptions {
    if (!this.oculto) return opcoes;
    return {
      ...opcoes,
      x: POSICAO_OCULTA,
      y: POSICAO_OCULTA,
      alwaysOnTop: false,
      // Janela com moldura o macOS puxa de volta para dentro da tela (a de Preferências cairia no canto): sem moldura ela fica onde pedimos.
      frame: false,
      focusable: false,
      skipTaskbar: true,
      paintWhenInitiallyHidden: true,
      enableLargerThanScreen: true,
      webPreferences: { ...opcoes.webPreferences, backgroundThrottling: false },
    };
  }

  private webPreferencesComum() {
    return {
      preload: this.d.preload,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
      webSecurity: true,
    } as const;
  }

  private prefsWeb() {
    return this.webPreferencesComum();
  }

  /** Impede navegação e janelas novas: o renderer só mostra as nossas páginas. */
  private endurecer(w: BrowserWindow): void {
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    w.webContents.on('will-navigate', (e) => e.preventDefault());
    w.webContents.on('will-attach-webview', (e) => e.preventDefault());
  }

  private async carregar(w: BrowserWindow, pagina: Pagina): Promise<void> {
    try {
      if (this.d.urlDev) await w.loadURL(`${this.d.urlDev}/${pagina}/index.html`);
      else await w.loadFile(join(this.d.pastaRenderer, pagina, 'index.html'));
    } catch (erro) {
      console.error(`[janelas] não carreguei a página ${pagina}: ${(erro as Error).message}`);
    }
  }
}
