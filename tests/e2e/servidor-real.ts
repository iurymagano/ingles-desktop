import { type ChildProcess, spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { RAIZ } from './app';

// Sobe o SERVIDOR DE VERDADE (servidor/) em modo local, numa porta livre: `npm run servidor:local`.
// Modo local = banco, login, tutor e pagamento falsos, tudo em memória e só em 127.0.0.1. Nenhuma conta em
// nenhum serviço, nenhum segredo: o código de login de qualquer e-mail é 000000.

export const CODIGO_LOCAL = '000000';

export interface ServidorReal {
  url: string;
  /** Para o servidor e tudo o que o npm abriu junto. */
  parar(): Promise<void>;
}

function portaLivre(): Promise<number> {
  return new Promise((ok, falhou) => {
    const sonda = createServer();
    sonda.once('error', falhou);
    sonda.listen(0, '127.0.0.1', () => {
      const endereco = sonda.address();
      const porta = typeof endereco === 'object' && endereco ? endereco.port : 0;
      sonda.close(() => (porta > 0 ? ok(porta) : falhou(new Error('Não achei uma porta livre.'))));
    });
  });
}

function encerrar(filho: ChildProcess): Promise<void> {
  return new Promise((ok) => {
    if (filho.exitCode !== null || filho.signalCode !== null || !filho.pid) return ok();
    const limite = setTimeout(() => {
      try {
        process.kill(-(filho.pid as number), 'SIGKILL');
      } catch {
        /* já saiu */
      }
    }, 5_000);
    filho.once('exit', () => {
      clearTimeout(limite);
      ok();
    });
    try {
      // O npm abre outros processos (sh, tsx, node): o grupo inteiro recebe o sinal.
      process.kill(-(filho.pid as number), 'SIGTERM');
    } catch {
      ok();
    }
  });
}

export async function iniciarServidorReal(): Promise<ServidorReal> {
  const porta = await portaLivre();
  const env: Record<string, string> = {};
  for (const [chave, valor] of Object.entries(process.env)) {
    // Nada do ambiente de quem roda os testes decide o modo nem os serviços do servidor.
    if (valor !== undefined && !/^(SERVIDOR_|SUPABASE_|STRIPE_|ANTHROPIC_|IA_|URL_PUBLICA)/.test(chave)) env[chave] = valor;
  }
  env.SERVIDOR_MODO = 'local';
  env.PORTA = String(porta);

  const filho = spawn('npm', ['run', 'servidor:local'], { cwd: RAIZ, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let saida = '';
  filho.stdout?.on('data', (d: Buffer) => (saida += d.toString()));
  filho.stderr?.on('data', (d: Buffer) => (saida += d.toString()));

  const url = `http://127.0.0.1:${porta}`;
  const limite = Date.now() + 40_000;
  try {
    for (;;) {
      if (filho.exitCode !== null) throw new Error(`O servidor local saiu antes de subir (código ${filho.exitCode}).\n${saida.slice(-600)}`);
      if (Date.now() > limite) throw new Error(`O servidor local não subiu em 40 s.\n${saida.slice(-600)}`);
      const resposta = await fetch(`${url}/v1/saude`).catch(() => null);
      if (resposta?.ok) break;
      await new Promise((ok) => setTimeout(ok, 250));
    }
  } catch (erro) {
    await encerrar(filho);
    throw erro;
  }
  return { url, parar: () => encerrar(filho) };
}
