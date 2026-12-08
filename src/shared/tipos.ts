// Tipos compartilhados entre main, preload e renderer (só tipos e constantes puras).

/** Mesmos valores de `process.platform`, sem depender dos tipos do Node (o renderer não os tem). */
export type Plataforma = 'darwin' | 'win32' | 'linux' | (string & {});

import type { EstadoAtalho, ResultadoAtalho } from './atalho';

export type IdiomaEntrada = 'en' | 'pt';

export interface Trecho {
  en: string;
  pt: string;
  nota?: string | undefined;
}

export interface Exemplo {
  en: string;
  pt: string;
}

/** Resposta do tutor, já validada. */
export interface RespostaTutor {
  entrada_idioma: IdiomaEntrada;
  frase_en: string;
  traducao_pt: string;
  trechos: Trecho[];
  exemplos: Exemplo[];
}

export type CodigoErro =
  | 'sem-chave'
  | 'chave-invalida'
  | 'rede'
  | 'timeout'
  | 'limite'
  | 'modelo'
  | 'recusa'
  | 'entrada-invalida'
  | 'resposta-invalida'
  | 'desconhecido';

export interface ErroTutor {
  codigo: CodigoErro;
  /** Texto amigável em pt-BR, pronto para a tela. Nunca contém segredo. */
  mensagem: string;
  tentarDeNovo: boolean;
}

export type ResultadoTutor = { ok: true; resposta: RespostaTutor } | { ok: false; erro: ErroTutor };

export type PreferenciaVoz = 'auto' | 'kokoro' | 'fish' | 'sistema';

/** Quem de fato falou. 'sistema' é o speechSynthesis do renderer; os outros três são comandos nativos. */
export type MotorVoz = 'kokoro' | 'fish' | 'sistema' | 'say' | 'spd-say' | 'espeak-ng' | 'powershell' | 'falsa';

export type MaterialJanela = 'vibrancy' | 'acrylic' | 'reserva' | 'solido';

export type OrigemChave = 'ambiente' | 'preferencias' | null;

/** Visão pública da configuração: nunca carrega valor de segredo. */
export interface ConfigPublica {
  modelo: string;
  modeloPadrao: string;
  modeloPorAmbiente: boolean;
  voz: PreferenciaVoz;
  velocidade: number;
  vozKokoro: string;
  fundoSolido: boolean;
  /** Pausa (em segundos) entre os itens do "Ouvir todas". */
  pausaTodas: number;
  /** Atalho global (formato do Electron, ex.: "Alt+Command+E") e o padrão desta plataforma. */
  atalho: string;
  atalhoPadrao: string;
  atalhoEstado: EstadoAtalho;
  chaveClaude: 'configurada' | 'nao-configurada';
  chaveClaudeOrigem: OrigemChave;
  fishChave: 'configurada' | 'nao-configurada';
  fishChaveOrigem: OrigemChave;
  fishVoiceId: 'configurado' | 'nao-configurado';
  fishVoiceIdOrigem: OrigemChave;
  /** false = sem keyring (ex.: Linux sem libsecret): não dá para guardar chaves no app. */
  criptoDisponivel: boolean;
  ultimoMotorVoz: MotorVoz | null;
  plataforma: Plataforma;
}

export type CampoSegredo = 'claude' | 'fishChave' | 'fishVoiceId';

export interface PreferenciasEditaveis {
  modelo: string;
  voz: PreferenciaVoz;
  velocidade: number;
  vozKokoro: string;
  fundoSolido: boolean;
  pausaTodas: number;
}

export interface ItemPalavra {
  id: string;
  termo: string;
  traducao: string;
  fraseOrigem: string;
  /** ISO 8601 */
  criadoEm: string;
}

export interface NovaPalavra {
  termo: string;
  traducao: string;
  fraseOrigem: string;
}

export interface ResultadoSalvar {
  adicionado: boolean;
  item: ItemPalavra;
}

export type PayloadVoz =
  | { tipo: 'audio'; motor: 'kokoro' | 'fish' | 'falsa'; mime: string; dados: Uint8Array; velocidadeReproducao: number }
  | { tipo: 'sistema'; velocidade: number }
  | { tipo: 'nativo'; motor: 'say' | 'spd-say' | 'espeak-ng' | 'powershell' }
  | { tipo: 'erro'; mensagem: string };

export interface StatusVoz {
  estado: 'baixando' | 'carregando' | 'pronta' | 'indisponivel';
  /** 0 a 100 enquanto baixa. */
  pct?: number | undefined;
}

/** Estado do modelo de reconhecimento de fala (Whisper local), no mesmo molde do da voz. */
export interface StatusFala {
  estado: 'baixando' | 'carregando' | 'pronta' | 'indisponivel';
  /** 0 a 100 enquanto baixa. */
  pct?: number | undefined;
}

export type ResultadoFala = { ok: true; texto: string; ms: number } | { ok: false; mensagem: string };

/** Permissão do microfone no sistema: 'liberado', 'negado' (o usuário recusou) ou 'indisponivel' (sem microfone/política). */
export type PermissaoMicrofone = 'liberado' | 'negado' | 'indisponivel';

export interface EstadoApp {
  modoBolinha: boolean;
  sempreNoTopo: boolean;
  plataforma: Plataforma;
  material: MaterialJanela;
}

export interface ResultadoSegredo {
  ok: boolean;
  mensagem?: string | undefined;
}

/** API exposta ao renderer pelo preload em `window.ingles`. */
export interface ApiIngles {
  estado: {
    obter(): Promise<EstadoApp>;
    aoMudar(cb: (e: EstadoApp) => void): () => void;
    definirBolinha(ligada: boolean): Promise<void>;
    fecharChat(): Promise<void>;
    abrirPreferencias(): Promise<void>;
  };
  tutor: {
    perguntar(texto: string): Promise<ResultadoTutor>;
  };
  palavras: {
    listar(): Promise<ItemPalavra[]>;
    salvar(p: NovaPalavra): Promise<ResultadoSalvar>;
    remover(id: string): Promise<void>;
    aoMudar(cb: (itens: ItemPalavra[]) => void): () => void;
  };
  voz: {
    falar(texto: string): Promise<PayloadVoz>;
    falarNativo(texto: string): Promise<PayloadVoz>;
    parar(): Promise<void>;
    registrarMotor(m: MotorVoz): void;
    aoMudarStatus(cb: (s: StatusVoz) => void): () => void;
  };
  fala: {
    /** `amostras`: PCM float mono a 16 kHz, no máximo uns 12 s. O áudio fica no computador. */
    reconhecer(amostras: Float32Array): Promise<ResultadoFala>;
    /** Pede ao main para baixar/carregar o modelo agora e devolve o estado atual. */
    preparar(): Promise<StatusFala>;
    /** Pede permissão do microfone ao sistema (só ao clicar no botão do microfone). */
    pedirMicrofone(): Promise<PermissaoMicrofone>;
    aoMudarStatus(cb: (s: StatusFala) => void): () => void;
  };
  atalho: {
    /** Troca o atalho global. Valida, tenta registrar e só então guarda; a mensagem vem pronta para a tela. */
    definir(acelerador: string): Promise<ResultadoAtalho>;
    /** Texto copiado que o atalho pediu para explicar e ainda não foi entregue (chat recém-aberto). */
    pegarPendente(): Promise<string | null>;
    /** O atalho foi usado com a janela já aberta: explique este texto. */
    aoExplicar(cb: (texto: string) => void): () => void;
  };
  config: {
    obter(): Promise<ConfigPublica>;
    salvar(p: Partial<PreferenciasEditaveis>): Promise<ConfigPublica>;
    salvarSegredo(campo: CampoSegredo, valor: string): Promise<ResultadoSegredo>;
    removerSegredo(campo: CampoSegredo): Promise<ConfigPublica>;
    aoMudar(cb: (c: ConfigPublica) => void): () => void;
  };
  orbe: {
    clicar(): void;
    arrastar(dx: number, dy: number): void;
    soltar(): void;
  };
}
