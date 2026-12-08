import type { Plataforma } from './tipos';

/**
 * Atalho global que abre o chat e explica o texto copiado.
 * Tudo aqui é puro (sem Electron): valida o que a pessoa digitou nas Preferências, mostra a
 * combinação como o sistema a escreve e prepara o texto da área de transferência.
 */

/** Como está o registro do atalho agora. */
export type EstadoAtalho =
  /** Registrado no sistema. */
  | 'ativo'
  /** O sistema recusou: outro app já usa essa combinação. */
  | 'em-uso'
  /** Registrado, mas numa sessão Wayland o sistema pode ignorar atalhos globais. */
  | 'wayland';

export type ResultadoAtalho = { ok: true; acelerador: string } | { ok: false; mensagem: string };

/** Limite do texto copiado que vai para o chat (o mesmo da caixa de texto). */
export const MAX_TEXTO_EXPLICAR = 500;

const ordemDosModificadores = ['Control', 'Alt', 'Shift', 'Command'] as const;
type Modificador = (typeof ordemDosModificadores)[number];

const MAC = 'darwin';

/** ⌥⌘E no Mac; Ctrl+Alt+E nos outros (Alt+Espaço abre o menu da janela no Windows). */
export function atalhoPadrao(plataforma: Plataforma): string {
  return plataforma === MAC ? 'Alt+Command+E' : 'Control+Alt+E';
}

/** Combinações que o próprio sistema já usa; registrar não adiantaria ou atrapalharia. */
const RESERVADAS: Record<'todas' | 'darwin' | 'win32' | 'linux', readonly string[]> = {
  todas: ['Alt+F4'],
  darwin: [
    'Control+Command+Q',
    'Control+Command+Space',
    'Alt+Command+D',
    'Alt+Command+H',
    'Alt+Command+M',
    'Shift+Command+Q',
    'Shift+Command+3',
    'Shift+Command+4',
    'Shift+Command+5',
  ],
  win32: ['Control+Shift+Escape'],
  linux: ['Control+Alt+T', 'Control+Alt+L'],
};

function reservada(canonico: string, plataforma: Plataforma): boolean {
  const lista = plataforma === 'darwin' ? RESERVADAS.darwin : plataforma === 'win32' ? RESERVADAS.win32 : plataforma === 'linux' ? RESERVADAS.linux : [];
  return RESERVADAS.todas.includes(canonico) || lista.includes(canonico);
}

/** Quebra "Ctrl + Alt + E" ou "⌥⌘E" nas teclas que a compõem. */
function partes(entrada: string): string[] {
  return entrada
    .replace(/⌘/g, '+Command+')
    .replace(/⌥/g, '+Alt+')
    .replace(/⌃/g, '+Control+')
    .replace(/⇧/g, '+Shift+')
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean);
}

function modificadorDe(token: string, plataforma: Plataforma): Modificador | { erro: string } | null {
  switch (token.toLowerCase()) {
    case 'ctrl':
    case 'control':
      return 'Control';
    case 'alt':
    case 'option':
    case 'opt':
      return 'Alt';
    case 'shift':
      return 'Shift';
    case 'cmd':
    case 'command':
    case 'meta':
    case 'super':
      return plataforma === MAC ? 'Command' : { erro: 'A tecla Command (ou a do Windows) não serve aqui. Use Ctrl, Alt ou Shift.' };
    case 'cmdorctrl':
    case 'commandorcontrol':
    case 'ctrlorcmd':
      return plataforma === MAC ? 'Command' : 'Control';
    default:
      return null;
  }
}

/** A tecla final: letra, número, F1 a F24 ou Espaço. Devolve null se não for nenhuma. */
function teclaFinal(token: string): string | null {
  const t = token.toLowerCase();
  if (/^[a-z0-9]$/.test(t)) return t.toUpperCase();
  const f = /^f([1-9]|1\d|2[0-4])$/.exec(t);
  if (f) return `F${f[1]}`;
  if (t === 'space' || t === 'espaço' || t === 'espaco') return 'Space';
  return null;
}

/**
 * Confere o que a pessoa digitou e devolve a combinação no formato do Electron
 * ("Control+Alt+E"), na ordem Control, Alt, Shift, Command, tecla.
 */
export function validarAtalho(entrada: string, plataforma: Plataforma): ResultadoAtalho {
  const exemplo = rotuloDoAtalho(atalhoPadrao(plataforma), plataforma);
  const tokens = partes(entrada);
  if (tokens.length === 0) return { ok: false, mensagem: `Digite uma combinação, por exemplo ${exemplo}.` };

  const modificadores = new Set<Modificador>();
  let tecla: string | null = null;
  for (const token of tokens) {
    const m = modificadorDe(token, plataforma);
    if (m !== null && typeof m === 'object') return { ok: false, mensagem: m.erro };
    if (m !== null) {
      modificadores.add(m);
      continue;
    }
    const t = teclaFinal(token);
    if (t === null) {
      return { ok: false, mensagem: `Não entendi "${token}". Use Ctrl, Alt, Shift${plataforma === MAC ? ' ou Command' : ''} e uma letra, um número ou F1 a F24.` };
    }
    if (tecla !== null) return { ok: false, mensagem: 'Use só uma tecla além dos modificadores (Ctrl, Alt, Shift).' };
    tecla = t;
  }
  if (tecla === null) return { ok: false, mensagem: `Falta a tecla final: uma letra, um número ou F1 a F24. Exemplo: ${exemplo}.` };

  const fortes = ['Control', 'Alt', 'Command'].filter((m) => modificadores.has(m as Modificador)).length;
  const ehTeclaF = /^F\d+$/.test(tecla);
  if (fortes === 0) return { ok: false, mensagem: `Inclua Ctrl, Alt${plataforma === MAC ? ' ou Command' : ''}: só Shift ou só a letra atrapalharia a digitação.` };
  if (!ehTeclaF && modificadores.size < 2) {
    return { ok: false, mensagem: `Use pelo menos dois modificadores, para não pegar um atalho comum de outro app. Exemplo: ${exemplo}.` };
  }

  const acelerador = [...ordemDosModificadores.filter((m) => modificadores.has(m)), tecla].join('+');
  if (reservada(acelerador, plataforma)) {
    return { ok: false, mensagem: `${rotuloDoAtalho(acelerador, plataforma)} já é usado pelo sistema. Escolha outra combinação.` };
  }
  return { ok: true, acelerador };
}

export interface TeclasApertadas {
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  meta: boolean;
  /** `KeyboardEvent.code`: independe do layout e do que Option/Alt escreve ("KeyE", "Digit1", "F5", "Space"). */
  code: string;
}

/**
 * Para gravar o atalho apertando as teclas no campo: monta a combinação quando ela já vale como
 * atalho (dois modificadores, ou um e uma tecla F). Um Ctrl+C ou Cmd+V comum devolve null, para o
 * campo continuar aceitando copiar e colar.
 */
export function aceleradorDoTeclado(t: TeclasApertadas): string | null {
  const tecla = /^Key([A-Z])$/.exec(t.code)?.[1] ?? /^Digit(\d)$/.exec(t.code)?.[1] ?? (/^F(\d{1,2})$/.test(t.code) ? t.code : null) ?? (t.code === 'Space' ? 'Space' : null);
  if (tecla === null) return null;
  const mods = [t.ctrl && 'Control', t.alt && 'Alt', t.shift && 'Shift', t.meta && 'Command'].filter((m): m is string => m !== false);
  const forte = t.ctrl || t.alt || t.meta;
  const ehTeclaF = /^F\d+$/.test(tecla);
  if (!forte || (!ehTeclaF && mods.length < 2)) return null;
  return [...mods, tecla].join('+');
}

/** A combinação como a pessoa a lê: ⌥⌘E no Mac, Ctrl+Alt+E nos outros. */
export function rotuloDoAtalho(acelerador: string, plataforma: Plataforma): string {
  const teclas = acelerador.split('+').map((t) => (t === 'Space' ? 'Espaço' : t));
  if (plataforma === MAC) {
    const simbolo: Record<string, string> = { Control: '⌃', Alt: '⌥', Shift: '⇧', Command: '⌘' };
    return teclas.map((t) => simbolo[t] ?? t).join('');
  }
  return teclas.map((t) => (t === 'Control' ? 'Ctrl' : t)).join('+');
}

export interface TextoEstadoAtalho {
  tom: 'ok' | 'aviso' | 'erro';
  texto: string;
}

/** O que dizer nas Preferências sobre o registro do atalho. */
export function textoDoEstadoAtalho(estado: EstadoAtalho, rotulo: string): TextoEstadoAtalho {
  switch (estado) {
    case 'ativo':
      return { tom: 'ok', texto: `Ativo: ${rotulo} abre o chat de qualquer lugar e explica o texto que você copiou.` };
    case 'em-uso':
      return { tom: 'erro', texto: `Outro app já usa ${rotulo}, então o atalho não vai funcionar. Escolha outra combinação.` };
    case 'wayland':
      return {
        tom: 'aviso',
        texto: `Registrado, mas em sessões Wayland o sistema pode ignorar atalhos globais. Se ${rotulo} não funcionar, abra o chat pelo ícone da bandeja.`,
      };
  }
}

/** Mensagem quando o sistema recusa registrar a combinação escolhida. */
export function mensagemEmUso(rotulo: string): string {
  return `Outro app já usa ${rotulo}. Escolha outra combinação.`;
}

/**
 * Texto copiado → o que vai para o chat: espaços arrumados e no máximo `max` caracteres
 * (cortando numa palavra, quando dá). Devolve null se não há texto.
 */
export function prepararTextoCopiado(bruto: unknown, max = MAX_TEXTO_EXPLICAR): string | null {
  if (typeof bruto !== 'string') return null;
  const limpo = bruto.replace(/\s+/g, ' ').trim();
  if (!limpo) return null;
  if (limpo.length <= max) return limpo;
  const cortado = limpo.slice(0, max).replace(/[\uD800-\uDBFF]$/, '');
  const ultimoEspaco = cortado.lastIndexOf(' ');
  return (ultimoEspaco > max * 0.6 ? cortado.slice(0, ultimoEspaco) : cortado).trimEnd();
}
