import type { CodigoErro, MotorVoz, StatusVoz } from './tipos';

/** Nome do motor de voz como a pessoa lê na etiqueta discreta do chat. */
export function rotuloMotor(motor: MotorVoz | null): string | null {
  switch (motor) {
    case 'kokoro':
      return 'voz natural (baixada no computador)';
    case 'fish':
      return 'voz online';
    case 'sistema':
    case 'say':
    case 'spd-say':
    case 'espeak-ng':
    case 'powershell':
      return 'voz do sistema';
    case 'falsa':
      return 'voz de teste';
    default:
      return null;
  }
}

/** Texto da etiqueta de voz: o andamento do download tem prioridade sobre o último motor. */
export function textoEtiquetaVoz(status: StatusVoz | null, motor: MotorVoz | null): string | null {
  if (status?.estado === 'baixando') {
    return status.pct && status.pct > 0 ? `Baixando a voz natural… ${Math.min(99, Math.round(status.pct))}%` : 'Baixando a voz natural…';
  }
  if (status?.estado === 'carregando') return 'Preparando a voz natural…';
  const nome = rotuloMotor(motor);
  return nome ? `Voz: ${nome}` : null;
}

/** Códigos de erro que levam a pessoa às Preferências em vez de "tentar de novo". */
export function erroPedePreferencias(codigo: CodigoErro): boolean {
  return codigo === 'sem-chave' || codigo === 'chave-invalida' || codigo === 'precisa-entrar';
}

/** "6 dez." ou "6 dez. 2025", conforme o ano. */
export function dataCurta(iso: string, agora: Date = new Date(), local = 'pt-BR'): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime()) || d.getTime() <= 0) return '';
  const opcoes: Intl.DateTimeFormatOptions =
    d.getFullYear() === agora.getFullYear() ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' };
  return d.toLocaleDateString(local, opcoes);
}
