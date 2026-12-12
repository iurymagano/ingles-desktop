// Atualizadores que não falam com a internet: o falso dos testes (unitários e e2e) e o "sem atualizador" do app em desenvolvimento.
import { EventEmitter } from 'node:events';
import type { AutoUpdaterLike } from './atualizar';

export class AutoUpdaterFalso implements AutoUpdaterLike {
  autoDownload = true;
  autoInstallOnAppQuit = true;
  verificacoes = 0;
  /** Cada chamada de quitAndInstall, com os argumentos recebidos. */
  instalacoes: Array<{ silencioso: boolean | undefined; reabrir: boolean | undefined }> = [];
  /** Se preenchido, checkForUpdates falha com este erro (simula rede fora do ar). */
  falhar: Error | null = null;
  private readonly emissor = new EventEmitter();

  on(evento: 'update-available' | 'update-downloaded', cb: (info: { version: string }) => void): this;
  on(evento: 'error', cb: (erro: Error) => void): this;
  on(evento: string, cb: (arg: never) => void): this {
    this.emissor.on(evento, cb as (...args: unknown[]) => void);
    return this;
  }

  checkForUpdates(): Promise<unknown> {
    this.verificacoes += 1;
    return this.falhar ? Promise.reject(this.falhar) : Promise.resolve(null);
  }

  quitAndInstall(isSilent?: boolean, isForceRunAfter?: boolean): void {
    this.instalacoes.push({ silencioso: isSilent, reabrir: isForceRunAfter });
  }

  /** Faz de conta que o servidor de atualização respondeu. */
  emitir(evento: 'update-available' | 'update-downloaded', versao: string): void {
    this.emissor.emit(evento, { version: versao });
  }

  emitirErro(erro: Error): void {
    this.emissor.emit('error', erro);
  }
}

/** Para o app fora de condições de atualizar: aceita tudo e não faz nada. */
export const semAtualizador: AutoUpdaterLike = {
  autoDownload: false,
  autoInstallOnAppQuit: false,
  checkForUpdates: () => Promise.resolve(null),
  quitAndInstall: () => undefined,
  on: () => undefined,
};
