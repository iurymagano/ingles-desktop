/** Lê um WAV PCM de 16 bits (o que o app gera) e devolve as amostras mono em float (-1..1). */
export function decodificarWavPcm16(buf: Uint8Array): { audio: Float32Array; taxa: number } {
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const texto = (pos: number, n: number) => String.fromCharCode(...buf.subarray(pos, pos + n));
  if (buf.length < 44 || texto(0, 4) !== 'RIFF' || texto(8, 4) !== 'WAVE') throw new Error('WAV inválido');
  let pos = 12;
  let taxa = 0;
  let canais = 1;
  let bits = 16;
  while (pos + 8 <= buf.length) {
    const id = texto(pos, 4);
    const tamanho = v.getUint32(pos + 4, true);
    if (id === 'fmt ') {
      if (v.getUint16(pos + 8, true) !== 1) throw new Error('WAV não é PCM');
      canais = v.getUint16(pos + 10, true);
      taxa = v.getUint32(pos + 12, true);
      bits = v.getUint16(pos + 22, true);
    } else if (id === 'data') {
      if (bits !== 16) throw new Error('só WAV de 16 bits');
      const fim = Math.min(buf.length, pos + 8 + tamanho);
      const quadros = Math.floor((fim - (pos + 8)) / (2 * canais));
      const audio = new Float32Array(quadros);
      for (let i = 0; i < quadros; i++) {
        // Mistura os canais em um só.
        let soma = 0;
        for (let c = 0; c < canais; c++) soma += v.getInt16(pos + 8 + (i * canais + c) * 2, true) / 0x8000;
        audio[i] = soma / canais;
      }
      return { audio, taxa };
    }
    pos += 8 + tamanho + (tamanho % 2);
  }
  throw new Error('WAV sem dados');
}
