import { resumoSeguroDeErro } from '../tutor/sanitizar';

export const FISH_URL = 'https://api.fish.audio/v1/tts';
export const FISH_MODELO = 's2.1-pro-free';
export const FISH_TIMEOUT_MS = 8000;

export interface CredenciaisFish {
  chave: string;
  voiceId: string;
}

type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

/**
 * Gera um MP3 pela Fish Audio. Devolve null em qualquer falha (a cadeia segue para o próximo
 * motor). Nunca loga a chave, o cabeçalho nem o corpo da resposta.
 */
export async function sintetizarFish(
  texto: string,
  cred: CredenciaisFish,
  op: { fetcher?: Fetcher; log?: (l: string) => void; timeoutMs?: number } = {},
): Promise<Buffer | null> {
  const fetcher = op.fetcher ?? ((url, init) => fetch(url, init));
  const log = op.log ?? ((l: string) => console.error(l));
  try {
    const resposta = await fetcher(FISH_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cred.chave}`,
        'Content-Type': 'application/json',
        model: FISH_MODELO,
      },
      body: JSON.stringify({ text: texto, reference_id: cred.voiceId, format: 'mp3' }),
      signal: AbortSignal.timeout(op.timeoutMs ?? FISH_TIMEOUT_MS),
    });
    if (!resposta.ok) {
      log(`[voz] Fish respondeu status=${resposta.status}`);
      return null;
    }
    const dados = Buffer.from(await resposta.arrayBuffer());
    return dados.length > 0 ? dados : null;
  } catch (erro) {
    log(`[voz] Fish falhou: ${resumoSeguroDeErro(erro)}`);
    return null;
  }
}
