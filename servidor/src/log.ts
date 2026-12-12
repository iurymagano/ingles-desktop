/**
 * Log do servidor. Regras de privacidade (LGPD):
 * - nunca recebe o texto que a pessoa mandou ao tutor, nem token, nem chave;
 * - só campos simples (texto curto, número, booleano), sempre passados por uma limpeza que mascara
 *   e-mails, tokens, chaves e segredos que escapem por engano.
 */
import { sanitizar } from './app-compartilhado';

export type CamposLog = Record<string, string | number | boolean | null | undefined>;
export type Log = (nivel: 'info' | 'aviso' | 'erro', evento: string, campos?: CamposLog) => void;

const EXTRAS: Array<[RegExp, string]> = [
  [/\b(?:sk|rk|pk|whsec)_(?:live_|test_)?[A-Za-z0-9]{6,}/g, '***'],
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g, '***'],
  [/[^\s@"'<>]+@[^\s@"'<>]+\.[^\s@"'<>]+/g, '***@***'],
];

export function limpar(valor: string): string {
  let saida = sanitizar(valor);
  for (const [padrao, troca] of EXTRAS) saida = saida.replace(padrao, troca);
  return saida.slice(0, 300);
}

export function criarLog(escrever: (linha: string) => void = (linha) => process.stdout.write(`${linha}\n`)): Log {
  return (nivel, evento, campos = {}) => {
    const limpos: Record<string, string | number | boolean | null> = {};
    for (const [chave, valor] of Object.entries(campos)) {
      // `nivel` e `evento` são do próprio log: um campo com esse nome não pode trocar o nome do evento.
      if (valor === undefined || chave === 'nivel' || chave === 'evento') continue;
      limpos[chave] = typeof valor === 'string' ? limpar(valor) : valor;
    }
    escrever(JSON.stringify({ nivel, evento, ...limpos }));
  };
}

/** Log que não escreve nada (testes). */
export const logMudo: Log = () => {};

/** Resumo de um erro para log: o nome e uma mensagem já limpa, sem o objeto inteiro (que pode trazer corpo de resposta). */
export function resumoDeErro(erro: unknown): string {
  if (erro instanceof Error) return limpar(`${erro.name}: ${erro.message}`);
  return limpar(String(erro));
}
