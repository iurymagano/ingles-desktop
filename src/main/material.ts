import type { MaterialJanela } from '../shared/tipos';

/**
 * Como a janela fica translúcida em cada sistema:
 *  - mac: vibrancy nativo;
 *  - Windows 11 22H2 ou mais novo (build 22621+): acrílico do sistema;
 *  - resto (Windows 10, Linux): fundo semitransparente do próprio app, que depende do
 *    compositor para ficar transparente de verdade.
 * "Fundo sólido" nas Preferências desliga tudo e usa cor opaca.
 */
export function materialDaJanela(plataforma: NodeJS.Platform, fundoSolido: boolean, releaseOs: string): MaterialJanela {
  if (fundoSolido) return 'solido';
  if (plataforma === 'darwin') return 'vibrancy';
  if (plataforma === 'win32') {
    const build = Number(releaseOs.split('.')[2] ?? 0);
    return build >= 22621 ? 'acrylic' : 'reserva';
  }
  return 'reserva';
}
