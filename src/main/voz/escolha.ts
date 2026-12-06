import type { PreferenciaVoz } from '../../shared/tipos';

export type EtapaVoz = 'kokoro' | 'fish' | 'sistema';

export interface EntradaEscolha {
  preferencia: PreferenciaVoz;
  /** Fish só entra com chave E id de voz. */
  temFish: boolean;
}

/**
 * Ordem em que os motores de voz são tentados. O último é sempre o do sistema, que quase nunca
 * falha, então a pessoa sempre ouve alguma coisa.
 *
 *   automática: Kokoro, Fish (se configurado), sistema
 *   Kokoro:     Kokoro, sistema
 *   Fish:       Fish (se configurado), Kokoro, sistema
 *   sistema:    só sistema
 */
export function montarCadeia({ preferencia, temFish }: EntradaEscolha): EtapaVoz[] {
  const fish: EtapaVoz[] = temFish ? ['fish'] : [];
  switch (preferencia) {
    case 'sistema':
      return ['sistema'];
    case 'kokoro':
      return ['kokoro', 'sistema'];
    case 'fish':
      return [...fish, 'kokoro', 'sistema'];
    case 'auto':
    default:
      return ['kokoro', ...fish, 'sistema'];
  }
}

export interface ComandoNativo {
  motor: 'say' | 'spd-say' | 'espeak-ng' | 'powershell';
  cmd: string;
  args: string[];
  /** Variáveis extras de ambiente (o texto vai por aqui no Windows, nunca dentro do comando). */
  env?: Record<string, string>;
}

/**
 * Comandos de voz do sistema, em ordem de tentativa, usados quando o `speechSynthesis` do
 * navegador não tem voz em inglês (comum no Linux). O texto sempre vai como argumento
 * separado ou por variável de ambiente, nunca concatenado numa linha de shell.
 */
export function comandosNativos(plataforma: NodeJS.Platform, texto: string, velocidade: number): ComandoNativo[] {
  const wpm = Math.round(175 * velocidade);
  switch (plataforma) {
    case 'darwin':
      return [
        { motor: 'say', cmd: 'say', args: ['-v', 'Samantha', '-r', String(wpm), '--', texto] },
        { motor: 'say', cmd: 'say', args: ['-r', String(wpm), '--', texto] },
      ];
    case 'linux': {
      const taxa = Math.max(-100, Math.min(100, Math.round((velocidade - 1) * 100)));
      return [
        { motor: 'spd-say', cmd: 'spd-say', args: ['-w', '-l', 'en', '-r', String(taxa), '--', texto] },
        { motor: 'espeak-ng', cmd: 'espeak-ng', args: ['-v', 'en-us', '-s', String(wpm), '--', texto] },
      ];
    }
    case 'win32':
      return [
        {
          motor: 'powershell',
          cmd: 'powershell.exe',
          args: [
            '-NoProfile',
            '-NonInteractive',
            '-Command',
            'Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; ' +
              `$s.Rate = ${Math.max(-10, Math.min(10, Math.round((velocidade - 1) * 10)))}; $s.Speak($env:INGLES_TEXTO)`,
          ],
          env: { INGLES_TEXTO: texto },
        },
      ];
    default:
      return [];
  }
}
