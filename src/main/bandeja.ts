import { join } from 'node:path';
import { Menu, type MenuItemConstructorOptions, Tray, nativeImage } from 'electron';
import { cliqueDaBandeja } from './clique-bandeja';
import type { Janelas } from './janelas';

export interface ItemMenuVisivel {
  label: string;
  type: string;
  checked: boolean;
  enabled: boolean;
  accelerator?: string | undefined;
}

/**
 * Ícone da barra de menus (mac) ou da bandeja (Windows/Linux) com o menu:
 * Abrir chat, Modo bolinha, Sempre no topo, Preferências, Sair.
 */
export class Bandeja {
  private tray: Tray | null = null;
  private atalho: string | null = null;
  private imagem: Electron.NativeImage | null = null;
  private atualizacao: { rotulo: string; acao: () => void; habilitado: boolean } | null = null;

  constructor(
    private readonly janelas: Janelas,
    private readonly pastaRecursos: string,
    private readonly sair: () => void,
    /** Só nos testes ocultos: monta o menu e o ícone, mas não põe nada na barra de menus de quem está usando o computador. */
    private readonly semIconeNaTela = false,
  ) {}

  /** Atalho global que foi registrado (para mostrar no menu). */
  definirAtalho(acelerador: string | null): void {
    this.atalho = acelerador;
    this.atualizar();
  }

  /**
   * Item de atualização no alto do menu: "Reiniciar para atualizar (X)", "Baixar a versão X" ou, desligado,
   * "Baixando a versão X…" (`habilitado: false`); null tira o item.
   */
  definirAtualizacao(item: { rotulo: string; acao: () => void; habilitado?: boolean } | null): void {
    this.atualizacao = item ? { ...item, habilitado: item.habilitado ?? true } : null;
    this.atualizar();
  }

  criar(): void {
    const imagem = this.carregarIcone();
    if (imagem.isEmpty()) {
      console.warn(`[bandeja] ícone não encontrado em ${this.pastaRecursos}; a bandeja ficaria invisível.`);
    }
    this.imagem = imagem;
    this.janelas.aoMudar(() => this.atualizar());
    if (this.semIconeNaTela) return;
    this.tray = new Tray(imagem);
    this.tray.setToolTip('Inglês Desktop');
    if (cliqueDaBandeja(process.platform) === 'alternar-chat') {
      // Windows: o clique alterna o chat e o botão direito abre o menu.
      this.tray.on('click', () => this.janelas.alternarChat());
      this.tray.on('right-click', () => this.tray?.popUpContextMenu(this.montarMenu()));
    } else if (process.platform === 'darwin') {
      // macOS: qualquer clique abre o menu, montado na hora para refletir o estado atual.
      this.tray.on('click', () => this.tray?.popUpContextMenu(this.montarMenu()));
      this.tray.on('right-click', () => this.tray?.popUpContextMenu(this.montarMenu()));
    }
    // Linux: o menu de contexto fixo (atualizar() o mantém em dia) é aberto pelo próprio ambiente.
    this.atualizar();
  }

  destruir(): void {
    this.tray?.destroy();
    this.tray = null;
  }

  private carregarIcone() {
    if (process.platform === 'darwin') {
      const img = nativeImage.createFromPath(join(this.pastaRecursos, 'bandejaTemplate.png'));
      img.setTemplateImage(true);
      return img;
    }
    const img = nativeImage.createFromPath(join(this.pastaRecursos, 'bandeja.png'));
    return process.platform === 'win32' ? img.resize({ width: 16, height: 16 }) : img;
  }

  private modelo(): MenuItemConstructorOptions[] {
    const cmd = process.platform === 'darwin' ? 'Command' : 'Control';
    const aviso: MenuItemConstructorOptions[] = this.atualizacao
      ? [{ label: this.atualizacao.rotulo, enabled: this.atualizacao.habilitado, click: () => this.atualizacao?.acao() }, { type: 'separator' }]
      : [];
    return [
      ...aviso,
      {
        label: 'Abrir chat',
        ...(this.atalho ? { accelerator: this.atalho } : {}),
        click: () => this.janelas.abrirChat(),
      },
      {
        label: 'Modo bolinha',
        type: 'checkbox',
        checked: this.janelas.modoBolinha,
        click: (item) => this.janelas.definirBolinha(item.checked),
      },
      {
        label: 'Sempre no topo',
        type: 'checkbox',
        checked: this.janelas.sempreNoTopo,
        click: (item) => this.janelas.definirSempreNoTopo(item.checked),
      },
      { type: 'separator' },
      { label: 'Preferências...', accelerator: `${cmd}+,`, click: () => this.janelas.abrirPreferencias() },
      { type: 'separator' },
      { label: 'Sair', accelerator: `${cmd}+Q`, click: () => this.sair() },
    ];
  }

  montarMenu(): Menu {
    return Menu.buildFromTemplate(this.modelo());
  }

  atualizar(): void {
    if (!this.tray) return;
    // Só o Linux usa o menu de contexto fixo; no mac ele é aberto no clique e no Windows no botão direito.
    if (process.platform === 'linux') this.tray.setContextMenu(this.montarMenu());
  }

  /** Só para os testes: o ícone foi achado e carregado? (no pacote ele vem de `extraResources`) */
  statusIcone(): { vazio: boolean; largura: number; altura: number; modelo: boolean } {
    const img = this.imagem;
    if (!img) return { vazio: true, largura: 0, altura: 0, modelo: false };
    const { width, height } = img.getSize();
    return { vazio: img.isEmpty(), largura: width, altura: height, modelo: img.isTemplateImage() };
  }

  /** Só para os testes: existe um ícone de verdade na barra de menus/bandeja? (não no modo oculto) */
  temIconeNaTela(): boolean {
    return this.tray !== null && !this.tray.isDestroyed();
  }

  /** Só para os testes: os itens como a pessoa os vê. */
  itensVisiveis(): ItemMenuVisivel[] {
    return this.montarMenu().items.map((i) => ({
      label: i.label,
      type: i.type,
      checked: i.checked,
      enabled: i.enabled,
      accelerator: i.accelerator ?? undefined,
    }));
  }

  /** Só para os testes: clica num item pelo texto, como faria o usuário. */
  clicarItem(label: string): boolean {
    const menu = this.montarMenu();
    const item = menu.items.find((i) => i.label === label);
    if (!item) return false;
    item.click();
    return true;
  }
}
