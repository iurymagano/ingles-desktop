import type { DadosRevisao, ItemPalavra, RespostaRevisao } from './tipos';

/** Dias até a próxima revisão depois de cada acerto seguido ("Sabia"): 1, 3, 7, 14 e 30 (e fica em 30). */
export const INTERVALOS_DIAS: readonly number[] = [1, 3, 7, 14, 30];

const FORMATO_DATA = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Dia local da pessoa, "AAAA-MM-DD". */
export function dataLocal(d: Date): string {
  const mes = String(d.getMonth() + 1).padStart(2, '0');
  const dia = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mes}-${dia}`;
}

export function dataValida(s: unknown): s is string {
  if (typeof s !== 'string') return false;
  const m = FORMATO_DATA.exec(s);
  if (!m) return false;
  const [ano, mes, dia] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const d = new Date(Date.UTC(ano, mes - 1, dia));
  return d.getUTCFullYear() === ano && d.getUTCMonth() === mes - 1 && d.getUTCDate() === dia;
}

/** Soma dias a uma data "AAAA-MM-DD" (conta de calendário, sem horário de verão no meio). */
export function somarDias(data: string, dias: number): string {
  const m = FORMATO_DATA.exec(data);
  if (!m) return data;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + dias));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

/** Diferença em dias entre duas datas "AAAA-MM-DD" (`b` menos `a`). */
export function diasEntre(a: string, b: string): number {
  const f = (s: string) => {
    const m = FORMATO_DATA.exec(s);
    return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : 0;
  };
  return Math.round((f(b) - f(a)) / 86_400_000);
}

/** Palavra nova: já viu hoje, então a primeira revisão é amanhã. */
export function dadosDePalavraNova(hoje: string): DadosRevisao {
  return { proxima: somarDias(hoje, 1), nivel: 0 };
}

/** Palavra que já existia sem agenda: entra na revisão de hoje. */
export function dadosMigrados(hoje: string): DadosRevisao {
  return { proxima: hoje, nivel: 0 };
}

/** Lê os dados de revisão guardados; o que estiver faltando ou estranho vira a agenda de uma palavra migrada. */
export function normalizarRevisao(bruto: unknown, hoje: string): DadosRevisao {
  if (typeof bruto !== 'object' || bruto === null) return dadosMigrados(hoje);
  const o = bruto as Record<string, unknown>;
  if (!dataValida(o.proxima)) return dadosMigrados(hoje);
  const nivel = typeof o.nivel === 'number' && Number.isFinite(o.nivel) ? Math.min(INTERVALOS_DIAS.length, Math.max(0, Math.floor(o.nivel))) : 0;
  const saida: DadosRevisao = { proxima: o.proxima, nivel };
  if (dataValida(o.ultimaData) && (o.ultimaResposta === 'errei' || o.ultimaResposta === 'dificil' || o.ultimaResposta === 'sabia')) {
    saida.ultimaData = o.ultimaData;
    saida.ultimaResposta = o.ultimaResposta;
  }
  return saida;
}

export function vencida(d: DadosRevisao, hoje: string): boolean {
  return d.proxima <= hoje;
}

export function vencidasHoje<T extends { revisao: DadosRevisao }>(itens: readonly T[], hoje: string): T[] {
  return itens.filter((i) => vencida(i.revisao, hoje));
}

/**
 * Nova agenda depois de uma resposta.
 * - Errei: recomeça os intervalos e volta hoje; se já tinha errado hoje, fica para amanhã.
 * - Difícil: volta amanhã (+1 dia) e recua um degrau.
 * - Sabia: avança um degrau (1, 3, 7, 14, 30 dias).
 */
export function aplicarResposta(d: DadosRevisao, resposta: RespostaRevisao, hoje: string): DadosRevisao {
  const marca = { ultimaData: hoje, ultimaResposta: resposta };
  switch (resposta) {
    case 'errei': {
      const jaErrouHoje = d.ultimaData === hoje && d.ultimaResposta === 'errei';
      return { proxima: jaErrouHoje ? somarDias(hoje, 1) : hoje, nivel: 0, ...marca };
    }
    case 'dificil':
      return { proxima: somarDias(hoje, 1), nivel: Math.max(0, d.nivel - 1), ...marca };
    case 'sabia': {
      const dias = INTERVALOS_DIAS[Math.min(d.nivel, INTERVALOS_DIAS.length - 1)] ?? 1;
      return { proxima: somarDias(hoje, dias), nivel: Math.min(INTERVALOS_DIAS.length, d.nivel + 1), ...marca };
    }
  }
}

/** Dia da próxima revisão (a mais cedo entre todas as palavras), ou null se não há palavras. */
export function proximaRevisao(itens: readonly ItemPalavra[], hoje: string): { data: string; dias: number } | null {
  let melhor: string | null = null;
  for (const i of itens) if (melhor === null || i.revisao.proxima < melhor) melhor = i.revisao.proxima;
  if (melhor === null) return null;
  return { data: melhor, dias: Math.max(0, diasEntre(hoje, melhor)) };
}

/** "hoje", "amanhã" ou "em 3 dias". */
export function textoProximaRevisao(dias: number): string {
  if (dias <= 0) return 'hoje';
  if (dias === 1) return 'amanhã';
  return `em ${dias} dias`;
}

/** Palavra criada hoje (no dia local), para o ponto laranja e o "hoje". */
export function criadaHoje(criadoEm: string, hoje: string): boolean {
  const t = Date.parse(criadoEm);
  return !Number.isNaN(t) && t > 0 && dataLocal(new Date(t)) === hoje;
}
