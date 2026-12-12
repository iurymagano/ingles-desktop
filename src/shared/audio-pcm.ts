// Contas simples sobre áudio PCM (float -1..1), sem DOM nem Node: valem no renderer e nos testes.

/** Taxa que o Whisper espera. */
export const TAXA_FALA = 16_000;
/** A gravação para sozinha neste tempo. */
export const LIMITE_GRAVACAO_S = 10;
/** Folga acima do limite, para o main recusar áudios absurdos sem cortar o normal. */
export const MAX_AMOSTRAS_FALA = TAXA_FALA * (LIMITE_GRAVACAO_S + 2);

/**
 * Converte a taxa de amostragem. Ao reduzir (48 kHz para 16 kHz), tira a média das amostras que
 * caem em cada ponto novo, o que funciona como um filtro simples contra chiado; ao aumentar,
 * interpola em linha reta.
 */
export function reamostrar(entrada: Float32Array, deTaxa: number, paraTaxa: number): Float32Array {
  if (!(deTaxa > 0) || !(paraTaxa > 0)) throw new Error('taxa inválida');
  if (deTaxa === paraTaxa || entrada.length === 0) return entrada.slice();
  const razao = deTaxa / paraTaxa;
  const tamanho = Math.max(1, Math.floor(entrada.length / razao));
  const saida = new Float32Array(tamanho);
  if (razao > 1) {
    for (let i = 0; i < tamanho; i++) {
      const ini = Math.floor(i * razao);
      const fim = Math.min(entrada.length, Math.max(ini + 1, Math.floor((i + 1) * razao)));
      let soma = 0;
      for (let j = ini; j < fim; j++) soma += entrada[j] as number;
      saida[i] = soma / (fim - ini);
    }
  } else {
    for (let i = 0; i < tamanho; i++) {
      const pos = i * razao;
      const a = Math.floor(pos);
      const b = Math.min(entrada.length - 1, a + 1);
      const f = pos - a;
      saida[i] = (entrada[a] as number) * (1 - f) + (entrada[b] as number) * f;
    }
  }
  return saida;
}

/** Volume médio (0 a 1) de um trecho, para a onda da tela e para detectar silêncio. */
export function nivelRms(amostras: Float32Array): number {
  if (amostras.length === 0) return 0;
  let soma = 0;
  for (let i = 0; i < amostras.length; i++) soma += (amostras[i] as number) ** 2;
  return Math.sqrt(soma / amostras.length);
}

/** Junta os pedaços que o microfone entregou, respeitando o limite de duração. */
export function juntarPedacos(pedacos: readonly Float32Array[], maxAmostras = Infinity): Float32Array {
  const total = Math.min(maxAmostras, pedacos.reduce((n, p) => n + p.length, 0));
  const saida = new Float32Array(total);
  let pos = 0;
  for (const p of pedacos) {
    if (pos >= total) break;
    const parte = p.length > total - pos ? p.subarray(0, total - pos) : p;
    saida.set(parte, pos);
    pos += parte.length;
  }
  return saida;
}

/** Duração em segundos. */
export function duracaoS(amostras: Float32Array, taxa = TAXA_FALA): number {
  return amostras.length / taxa;
}

/** "0:03", para o cronômetro da gravação. */
export function textoTempo(segundos: number): string {
  const s = Math.max(0, Math.floor(segundos));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
