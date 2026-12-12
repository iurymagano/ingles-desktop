// Atualização do app pelas Releases do GitHub (electron-updater).
//  - Windows (NSIS) e Linux (AppImage): baixa em segundo plano; a bandeja mostra "Baixando a versão X…" (item
//    desligado) e, com o download pronto, "Reiniciar para atualizar (X)".
//  - Mac: o app ainda não é assinado pela Apple, e sem assinatura o macOS não deixa o app se instalar sozinho.
//    Então só DETECTA a versão nova (sem baixar) e mostra "Baixar a versão X", que abre a página da versão no navegador.
//  - Desligado em desenvolvimento, nos testes e no Linux fora do AppImage.
import { SEM_ATUALIZACAO, type EstadoAtualizacao } from '../shared/atualizacao';
import { resumoSeguroDeErro } from './tutor/sanitizar';

export const REPO_RELEASES = 'https://github.com/iurymagano/ingles-desktop/releases';
export const PRIMEIRA_VERIFICACAO_MS = 20_000;
export const INTERVALO_VERIFICACAO_MS = 6 * 60 * 60_000;

/** O pedaço do `autoUpdater` do electron-updater que usamos (nos testes entra um falso). */
export interface AutoUpdaterLike {
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  checkForUpdates(): Promise<unknown>;
  quitAndInstall(isSilent?: boolean, isForceRunAfter?: boolean): void;
  on(evento: 'update-available' | 'update-downloaded', cb: (info: { version: string }) => void): unknown;
  on(evento: 'error', cb: (erro: Error) => void): unknown;
}

/** 'completo' baixa e instala; 'so-avisar' só detecta a versão nova. */
export type ModoAtualizacao = 'completo' | 'so-avisar';

export function modoDaPlataforma(plataforma: NodeJS.Platform): ModoAtualizacao {
  // Quando o app do Mac passar a ser assinado e notarizado, troque para 'completo'.
  return plataforma === 'darwin' ? 'so-avisar' : 'completo';
}

/** Por que a atualização fica desligada (texto para o log), ou null se pode ligar. */
export function motivoDesligado(op: {
  empacotado: boolean;
  teste: boolean;
  oculto: boolean;
  plataforma: NodeJS.Platform;
  appImage: string | undefined;
}): string | null {
  if (op.teste || op.oculto) return 'modo de teste';
  if (!op.empacotado) return 'app em desenvolvimento';
  if (op.plataforma === 'linux' && !op.appImage) return 'Linux fora do AppImage (instale uma versão nova pelo gerenciador de pacotes ou baixe o AppImage)';
  return null;
}

const VERSAO = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]{1,40})?$/;

/** A página da versão mais nova no GitHub: o endereço é fixo, nada vindo do servidor de atualização entra nele. */
export const URL_ULTIMA_VERSAO = `${REPO_RELEASES}/latest`;

export interface OpcoesAtualizador {
  updater: AutoUpdaterLike;
  modo: ModoAtualizacao;
  /** Abre um endereço no navegador (shell.openExternal). */
  abrirExterno(url: string): Promise<void> | void;
  aoMudar?(estado: EstadoAtualizacao): void;
  log?(linha: string): void;
}

export class Atualizador {
  private atual: EstadoAtualizacao = SEM_ATUALIZACAO;
  private verificando = false;
  private primeira: ReturnType<typeof setTimeout> | null = null;
  private periodica: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly op: OpcoesAtualizador) {}

  private log(linha: string): void {
    (this.op.log ?? ((l: string) => console.error(l)))(linha);
  }

  estado(): EstadoAtualizacao {
    return this.atual;
  }

  private definir(estado: EstadoAtualizacao): void {
    if (estado.tipo === this.atual.tipo && estado.versao === this.atual.versao) return;
    this.atual = estado;
    this.op.aoMudar?.(estado);
  }

  /** Liga os avisos e agenda a primeira verificação (logo depois de abrir) e as seguintes (a cada 6 h). */
  iniciar(): void {
    const u = this.op.updater;
    const completo = this.op.modo === 'completo';
    u.autoDownload = completo;
    u.autoInstallOnAppQuit = completo;

    u.on('update-available', (info) => {
      if (!VERSAO.test(info.version)) return;
      // Mac: só avisar (sem download não há "pronto para instalar", há "baixar"). Windows e Linux: o download já começou.
      if (completo) this.definir({ tipo: 'baixando', versao: info.version, rotulo: `Baixando a versão ${info.version}…` });
      else this.definir({ tipo: 'baixar', versao: info.version, rotulo: `Baixar a versão ${info.version}` });
    });
    u.on('update-downloaded', (info) => {
      if (completo && VERSAO.test(info.version)) {
        this.definir({ tipo: 'reiniciar', versao: info.version, rotulo: `Reiniciar para atualizar (${info.version})` });
      }
    });
    u.on('error', (erro) => {
      this.log(`[atualizar] ${resumoSeguroDeErro(erro)}`);
      // Download que falhou: tira o "Baixando…" do menu; a próxima verificação tenta de novo.
      if (this.atual.tipo === 'baixando') this.definir(SEM_ATUALIZACAO);
    });

    this.primeira = setTimeout(() => void this.verificar(), PRIMEIRA_VERIFICACAO_MS);
    this.periodica = setInterval(() => void this.verificar(), INTERVALO_VERIFICACAO_MS);
    // Os temporizadores não devem impedir o app de fechar.
    this.primeira.unref?.();
    this.periodica.unref?.();
  }

  parar(): void {
    if (this.primeira) clearTimeout(this.primeira);
    if (this.periodica) clearInterval(this.periodica);
    this.primeira = null;
    this.periodica = null;
  }

  /** Procura uma versão nova. Falha de rede ou de servidor só vai para o log: não atrapalha quem está usando. */
  async verificar(): Promise<void> {
    if (this.verificando || this.atual.tipo === 'reiniciar') return;
    this.verificando = true;
    try {
      await this.op.updater.checkForUpdates();
    } catch (erro) {
      this.log(`[atualizar] não consegui verificar: ${resumoSeguroDeErro(erro)}`);
    } finally {
      this.verificando = false;
    }
  }

  /** O clique no item da bandeja ou no aviso do chat. */
  executar(): void {
    const e = this.atual;
    if (e.tipo === 'reiniciar') {
      // Não silencioso (mostra o instalador) e abre o app de novo depois.
      this.op.updater.quitAndInstall(false, true);
    } else if (e.tipo === 'baixar' && e.versao) {
      void Promise.resolve(this.op.abrirExterno(URL_ULTIMA_VERSAO)).catch((erro: unknown) =>
        this.log(`[atualizar] não consegui abrir o navegador: ${resumoSeguroDeErro(erro)}`),
      );
    }
  }
}
