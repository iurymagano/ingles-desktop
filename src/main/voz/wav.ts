/** Junta vários trechos de áudio (mesma taxa) em um só. */
export function concatenarAudio(partes: readonly Float32Array[]): Float32Array {
  const total = partes.reduce((n, p) => n + p.length, 0);
  const saida = new Float32Array(total);
  let pos = 0;
  for (const p of partes) {
    saida.set(p, pos);
    pos += p.length;
  }
  return saida;
}

/** Silêncio curto (em segundos) para separar as frases de um texto longo. */
export function silencio(segundos: number, taxa: number): Float32Array {
  return new Float32Array(Math.max(0, Math.round(segundos * taxa)));
}

/**
 * Codifica amostras float (-1..1) em WAV PCM 16 bits mono. O `toWav()` do kokoro-js gera WAV em
 * ponto flutuante, que nem todo player aceita; PCM16 toca em qualquer lugar.
 */
export function codificarWavPcm16(amostras: Float32Array, taxa: number): Buffer {
  const bytesDados = amostras.length * 2;
  const buf = Buffer.alloc(44 + bytesDados);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + bytesDados, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16); // tamanho do bloco fmt
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(taxa, 24);
  buf.writeUInt32LE(taxa * 2, 28); // bytes por segundo
  buf.writeUInt16LE(2, 32); // bytes por amostra
  buf.writeUInt16LE(16, 34); // bits
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(bytesDados, 40);
  for (let i = 0; i < amostras.length; i++) {
    const v = Math.max(-1, Math.min(1, amostras[i] ?? 0));
    buf.writeInt16LE(Math.round(v < 0 ? v * 0x8000 : v * 0x7fff), 44 + i * 2);
  }
  return buf;
}

/** Divide um texto em frases de até `max` caracteres (o Kokoro corta em ~510 tokens por chamada). */
export function dividirEmFrases(texto: string, max = 280): string[] {
  const limpo = texto.replace(/\s+/g, ' ').trim();
  if (!limpo) return [];
  const frases = limpo.match(/[^.!?;:]+[.!?;:]*\s*/g) ?? [limpo];
  const saida: string[] = [];
  let atual = '';
  for (const f of frases) {
    const parte = f.trim();
    if (!parte) continue;
    if (parte.length > max) {
      if (atual) saida.push(atual);
      atual = '';
      for (let i = 0; i < parte.length; i += max) saida.push(parte.slice(i, i + max));
      continue;
    }
    if (atual && (atual + ' ' + parte).length > max) {
      saida.push(atual);
      atual = parte;
    } else {
      atual = atual ? `${atual} ${parte}` : parte;
    }
  }
  if (atual) saida.push(atual);
  return saida;
}

/** WAV de silêncio, usado pela voz falsa dos testes. */
export function wavSilencioso(segundos = 0.25, taxa = 24000): Buffer {
  return codificarWavPcm16(silencio(segundos, taxa), taxa);
}
