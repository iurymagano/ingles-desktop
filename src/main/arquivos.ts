import { randomBytes } from 'node:crypto';
import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeSync } from 'node:fs';
import { dirname } from 'node:path';

/**
 * Escrita atômica: grava num arquivo temporário ao lado, força para o disco e troca de nome.
 * Se o app cair no meio, o arquivo original continua inteiro.
 */
export function escreverAtomico(caminho: string, conteudo: string | Uint8Array, modo = 0o600): void {
  mkdirSync(dirname(caminho), { recursive: true });
  const tmp = `${caminho}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  const fd = openSync(tmp, 'w', modo);
  try {
    if (typeof conteudo === 'string') writeSync(fd, conteudo);
    else writeSync(fd, conteudo);
    fsyncSync(fd);
  } catch (erro) {
    closeSync(fd);
    try {
      unlinkSync(tmp);
    } catch {
      /* já não existe */
    }
    throw erro;
  }
  closeSync(fd);
  renameSync(tmp, caminho);
}

export function escreverJsonAtomico(caminho: string, valor: unknown): void {
  escreverAtomico(caminho, JSON.stringify(valor, null, 2));
}

/** Lê um JSON. Devolve null se o arquivo não existe ou está corrompido (nunca lança). */
export function lerJson(caminho: string): unknown {
  let bruto: string;
  try {
    bruto = readFileSync(caminho, 'utf8');
  } catch {
    return null;
  }
  try {
    return JSON.parse(bruto);
  } catch {
    return null;
  }
}
