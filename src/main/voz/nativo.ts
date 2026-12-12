import { type ChildProcess, spawn } from 'node:child_process';
import { type ComandoNativo, comandosNativos } from './escolha';

export interface ResultadoNativo {
  motor: ComandoNativo['motor'];
}

/**
 * Fala pelo comando de voz do sistema (say, spd-say, espeak-ng ou PowerShell). Tenta cada comando
 * em ordem até um funcionar. Resolve quando termina de falar; `parar()` interrompe.
 */
export class VozNativa {
  private filho: ChildProcess | null = null;
  private geracao = 0;

  constructor(
    private readonly plataforma: NodeJS.Platform = process.platform,
    private readonly executar: typeof spawn = spawn,
  ) {}

  parar(): void {
    this.geracao++;
    const f = this.filho;
    this.filho = null;
    if (f && !f.killed) f.kill();
  }

  async falar(texto: string, velocidade: number): Promise<ResultadoNativo | null> {
    this.parar();
    const minha = this.geracao;
    for (const c of comandosNativos(this.plataforma, texto, velocidade)) {
      if (minha !== this.geracao) return null; // outro áudio começou
      const resultado = await this.rodar(c, minha);
      if (resultado === 'ok') return { motor: c.motor };
      if (resultado === 'interrompido') return null;
    }
    return null;
  }

  private rodar(c: ComandoNativo, minha: number): Promise<'ok' | 'falhou' | 'interrompido'> {
    return new Promise((resolver) => {
      let filho: ChildProcess;
      try {
        filho = this.executar(c.cmd, c.args, {
          stdio: 'ignore',
          env: c.env ? { ...process.env, ...c.env } : process.env,
        });
      } catch {
        resolver('falhou');
        return;
      }
      this.filho = filho;
      filho.once('error', () => resolver('falhou')); // comando não instalado
      filho.once('close', (codigo, sinal) => {
        if (this.filho === filho) this.filho = null;
        if (minha !== this.geracao) resolver('interrompido');
        else resolver(codigo === 0 && !sinal ? 'ok' : 'falhou');
      });
    });
  }
}
