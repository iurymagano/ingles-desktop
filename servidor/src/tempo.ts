/** Datas no fuso do Brasil. O dia de uso vira à meia-noite de America/Sao_Paulo; o mês começa no dia 1. */
export const FUSO = 'America/Sao_Paulo';

const formato = new Intl.DateTimeFormat('en-US', {
  timeZone: FUSO,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

function partes(instante: Date) {
  const p: Record<string, number> = {};
  for (const parte of formato.formatToParts(instante)) {
    if (parte.type !== 'literal') p[parte.type] = Number(parte.value);
  }
  return p as { year: number; month: number; day: number; hour: number; minute: number; second: number };
}

const dois = (n: number) => String(n).padStart(2, '0');

/** O dia civil de São Paulo no instante dado, como AAAA-MM-DD. */
export function diaSaoPaulo(instante: Date): string {
  const p = partes(instante);
  return `${p.year}-${dois(p.month)}-${dois(p.day)}`;
}

/** Primeiro dia do mês do dia dado (AAAA-MM-DD). */
export function inicioDoMes(dia: string): string {
  return `${dia.slice(0, 7)}-01`;
}

/** Quanto o relógio de São Paulo está à frente do UTC no instante dado (negativo, em ms). */
function deslocamentoMs(instante: Date): number {
  const p = partes(instante);
  const comoUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return comoUtc - Math.floor(instante.getTime() / 1000) * 1000;
}

/** O instante em que o dia AAAA-MM-DD começa em São Paulo (00:00 local). */
export function inicioDoDia(dia: string): Date {
  const [ano, mes, d] = dia.split('-').map(Number) as [number, number, number];
  const chute = Date.UTC(ano, mes - 1, d);
  const primeiro = new Date(chute - deslocamentoMs(new Date(chute)));
  return new Date(chute - deslocamentoMs(primeiro));
}

/** O instante em que o contador do dia volta a zero: a próxima meia-noite de São Paulo. */
export function proximaMeiaNoite(instante: Date): Date {
  const [ano, mes, d] = diaSaoPaulo(instante).split('-').map(Number) as [number, number, number];
  const amanha = new Date(Date.UTC(ano, mes - 1, d + 1));
  return inicioDoDia(`${amanha.getUTCFullYear()}-${dois(amanha.getUTCMonth() + 1)}-${dois(amanha.getUTCDate())}`);
}
