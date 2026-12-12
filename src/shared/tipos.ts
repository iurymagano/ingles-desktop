// Tipos compartilhados entre main, preload e renderer (só tipos e constantes puras).

/** Mesmos valores de `process.platform`, sem depender dos tipos do Node (o renderer não os tem). */
export type Plataforma = 'darwin' | 'win32' | 'linux' | (string & {});

import type { Ciclo, PlanoPago } from './api-servidor';
import type { EstadoAtualizacao } from './atualizacao';
import type { EstadoAtalho, ResultadoAtalho } from './atalho';
import type { EstadoConta, LimiteAtingido, ResultadoConta } from './conta';

export type IdiomaEntrada = 'en' | 'pt';

export interface Trecho {
  en: string;
  pt: string;
  nota?: string | undefined;
  /** O trecho com as sílabas separadas por hífen e a sílaba forte em maiúsculas (ex.: "re-SPOND"). */
  silaba_forte?: string | undefined;
  /** Dica curta, em pt-BR, para um brasileiro (th, -ed, vogais, h aspirado...). Só quando ajuda de verdade. */
  dica_br?: string | undefined;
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
  /** Sem chave própria e sem conta: a pessoa precisa entrar. */
  | 'precisa-entrar'
  /** O plano da conta chegou ao limite de pedidos (detalhe em `limite`). */
  | 'limite-atingido'
  | 'desconhecido';

export interface ErroTutor {
  codigo: CodigoErro;
  /** Texto amigável em pt-BR, pronto para a tela. Nunca contém segredo. */
  mensagem: string;
  tentarDeNovo: boolean;
  /** Só em 'limite-atingido': plano, tipo (dia ou mês) e uso, para a tela mostrar e oferecer o Assinar. */
  limite?: LimiteAtingido | undefined;
  /** Só quando o servidor mandou esperar (muitos pedidos seguidos): segundos até tentar de novo. */
  esperarSegundos?: number | undefined;
}

export type Resultado<T> = { ok: true; resposta: T } | { ok: false; erro: ErroTutor };

export type ResultadoTutor = Resultado<RespostaTutor>;

// ---- Conversa ----

export type Tema = 'livre' | 'restaurante' | 'trabalho' | 'viagem';

export interface MensagemConversa {
  papel: 'aluno' | 'parceiro';
  texto: string;
}

/** `mensagem` vazia pede ao parceiro que abra a conversa. `historico` vem sem a mensagem nova. */
export interface PedidoConversa {
  tema: Tema;
  historico: MensagemConversa[];
  mensagem: string;
}

export interface CorrecaoConversa {
  frase_en: string;
  porque_pt: string;
}

export interface AjudaConversa {
  frase_en: string;
  traducao_pt: string;
  trechos: Trecho[];
}

export interface RespostaConversa {
  parceiro_en: string;
  parceiro_pt: string;
  correcao?: CorrecaoConversa | undefined;
  ajuda?: AjudaConversa | undefined;
}

export type ResultadoConversa = Resultado<RespostaConversa>;

// ---- Corrigir meu texto ----

export interface MudancaTexto {
  antes: string;
  depois: string;
  porque_pt: string;
}

export interface RespostaCorrecao {
  texto_corrigido: string;
  mudancas: MudancaTexto[];
}

export type ResultadoCorrecao = Resultado<RespostaCorrecao>;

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
  /** Todo trecho explicado entra sozinho em Palavras. */
  palavrasAuto: boolean;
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
  palavrasAuto: boolean;
  pausaTodas: number;
}

/** Agenda da revisão espaçada de uma palavra. Datas são dias locais, "AAAA-MM-DD". */
export interface DadosRevisao {
  /** A palavra volta à revisão a partir deste dia. */
  proxima: string;
  /** Quantas vezes seguidas a pessoa acertou (0 = nova ou errou); escolhe o próximo intervalo. */
  nivel: number;
  ultimaData?: string | undefined;
  ultimaResposta?: RespostaRevisao | undefined;
}

export type RespostaRevisao = 'errei' | 'dificil' | 'sabia';

export interface ItemPalavra {
  id: string;
  termo: string;
  traducao: string;
  fraseOrigem: string;
  /** ISO 8601 */
  criadoEm: string;
  revisao: DadosRevisao;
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

/** Blocos das Preferências que outras telas sabem abrir. */
export const SECOES_PREFS = ['chave'] as const;
export type SecaoPrefs = (typeof SECOES_PREFS)[number];

/** Telas que um pedido de fora (as Preferências, por exemplo) pode abrir dentro do chat. */
export const TELAS_CHAT = ['entrar'] as const;
export type TelaChat = (typeof TELAS_CHAT)[number];

/** API exposta ao renderer pelo preload em `window.ingles`. */
export interface ApiIngles {
  estado: {
    obter(): Promise<EstadoApp>;
    aoMudar(cb: (e: EstadoApp) => void): () => void;
    definirBolinha(ligada: boolean): Promise<void>;
    fecharChat(): Promise<void>;
    /** Traz o chat para a frente; `tela` já abre nele a tela pedida (hoje só o "Entrar"). */
    abrirChat(tela?: TelaChat): Promise<void>;
    /** Só no chat: a tela que o pedido de abrir deixou esperando (e limpa o pedido). */
    telaChatPendente(): Promise<TelaChat | null>;
    /** Só no chat: há um pedido novo de tela com a janela já aberta (busque com `telaChatPendente`). */
    aoPedirTelaChat(cb: () => void): () => void;
    /** `secao` leva a pessoa direto a um bloco das Preferências (hoje só a chave própria da Anthropic). */
    abrirPreferencias(secao?: SecaoPrefs): Promise<void>;
    /** Só nas Preferências: a seção que o pedido de abrir deixou esperando (e limpa o pedido). */
    secaoPrefsPendente(): Promise<SecaoPrefs | null>;
    /** Só nas Preferências: pedido de ir a uma seção com a janela já aberta. */
    aoIrParaSecaoPrefs(cb: (secao: SecaoPrefs) => void): () => void;
  };
  tutor: {
    perguntar(texto: string): Promise<ResultadoTutor>;
    conversar(pedido: PedidoConversa): Promise<ResultadoConversa>;
    corrigir(texto: string): Promise<ResultadoCorrecao>;
  };
  palavras: {
    listar(): Promise<ItemPalavra[]>;
    salvar(p: NovaPalavra): Promise<ResultadoSalvar>;
    remover(id: string): Promise<void>;
    /** Registra a resposta da revisão e devolve a palavra com a nova agenda. */
    revisar(id: string, resposta: RespostaRevisao): Promise<ItemPalavra | null>;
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
  conta: {
    /** Estado da conta agora, sem falar com o servidor. */
    obter(): Promise<EstadoConta>;
    /** Lê plano e uso no servidor e devolve o estado novo. */
    atualizar(): Promise<EstadoConta>;
    /** Pede o código de 6 dígitos por e-mail. */
    pedirCodigo(email: string): Promise<ResultadoConta>;
    entrar(email: string, codigo: string): Promise<ResultadoConta<{ estado: EstadoConta }>>;
    sair(): Promise<EstadoConta>;
    /** Pede a página de pagamento e abre no navegador. O app só avisa que abriu. */
    assinar(plano: PlanoPago, ciclo: Ciclo): Promise<ResultadoConta>;
    /** Abre o portal da assinatura (cartão, faturas, mudar de plano) no navegador. */
    gerenciar(): Promise<ResultadoConta>;
    /** Cancela no fim do período; `aviso` diz até quando o acesso continua. */
    cancelar(): Promise<ResultadoConta<{ estado: EstadoConta; aviso: string }>>;
    /** Apaga a conta no servidor e tira a sessão deste computador. Sem volta: a tela confirma antes. */
    excluir(): Promise<ResultadoConta<{ estado: EstadoConta }>>;
    aoMudar(cb: (e: EstadoConta) => void): () => void;
  };
  atualizacao: {
    obter(): Promise<EstadoAtualizacao>;
    /** Baixar a versão nova (Mac: abre a página no navegador) ou reiniciar para instalar. */
    executar(): Promise<void>;
    aoMudar(cb: (e: EstadoAtualizacao) => void): () => void;
  };
  /** Copia um texto para a área de transferência (feito no processo principal). */
  copiar(texto: string): Promise<void>;
  orbe: {
    clicar(): void;
    arrastar(dx: number, dy: number): void;
    soltar(): void;
  };
}
