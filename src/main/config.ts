import { join } from 'node:path';
import { type EstadoAtalho, atalhoPadrao, validarAtalho } from '../shared/atalho';
import type {
  CampoSegredo,
  ConfigPublica,
  MotorVoz,
  OrigemChave,
  PreferenciaVoz,
  PreferenciasEditaveis,
  ResultadoSegredo,
} from '../shared/tipos';
import {
  PAUSA_TODAS_MAX,
  PAUSA_TODAS_MIN,
  PAUSA_TODAS_PADRAO,
  VELOCIDADE_MAX,
  VELOCIDADE_MIN,
  VELOCIDADE_PADRAO,
  VOZES_KOKORO,
} from '../shared/vozes';
import type { Sessao } from '../shared/api-servidor';
import { escreverJsonAtomico, lerJson } from './arquivos';
import type { Cofre } from './cofre';
import { EsquemaSessaoGuardada } from './conta/esquemas';
import { MODELO_PADRAO } from './tutor/cliente';
import { registrarSegredo } from './tutor/sanitizar';

const VOZES_PREFERIDAS: PreferenciaVoz[] = ['auto', 'kokoro', 'fish', 'sistema'];

interface PreferenciasArquivo extends PreferenciasEditaveis {
  versao: 1;
  /** Atalho global, no formato do Electron. Só o main grava (por `salvarAtalho`). */
  atalho: string;
}

const PADRAO: Omit<PreferenciasArquivo, 'atalho'> = {
  versao: 1,
  modelo: '',
  voz: 'auto',
  velocidade: VELOCIDADE_PADRAO,
  vozKokoro: 'af_heart',
  fundoSolido: false,
  palavrasAuto: true,
  pausaTodas: PAUSA_TODAS_PADRAO,
};

/** Sessão da conta no servidor, como fica guardada (cifrada) no segredos.json. */
export interface SessaoGuardada extends Sessao {
  email: string;
}

/** Campos que só o main grava (não passam pelo `salvarSegredo` da tela). */
type CampoInterno = 'sessaoConta';
type SegredosArquivo = Partial<Record<CampoSegredo | CampoInterno, string>>; // valores em base64 do texto cifrado

export interface OpcoesConfig {
  /** Pasta de dados do app (app.getPath('userData')). */
  dir: string;
  cofre: Cofre;
  env?: NodeJS.ProcessEnv;
  plataforma?: NodeJS.Platform;
}

function limitar(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

function normalizarPreferencias(bruto: unknown, plataforma: NodeJS.Platform): PreferenciasArquivo {
  const o = (typeof bruto === 'object' && bruto !== null ? bruto : {}) as Record<string, unknown>;
  const modelo = typeof o.modelo === 'string' && /^[\w.:-]{1,100}$/.test(o.modelo.trim()) ? o.modelo.trim() : '';
  const voz = VOZES_PREFERIDAS.includes(o.voz as PreferenciaVoz) ? (o.voz as PreferenciaVoz) : PADRAO.voz;
  const velocidade =
    typeof o.velocidade === 'number' && Number.isFinite(o.velocidade)
      ? Math.round(limitar(o.velocidade, VELOCIDADE_MIN, VELOCIDADE_MAX) * 100) / 100
      : PADRAO.velocidade;
  const vozKokoro = VOZES_KOKORO.some((v) => v.id === o.vozKokoro) ? (o.vozKokoro as string) : PADRAO.vozKokoro;
  // palavrasAuto ligado por padrão: só desliga quando o valor guardado é exatamente `false`.
  const pausaTodas =
    typeof o.pausaTodas === 'number' && Number.isFinite(o.pausaTodas)
      ? Math.round(limitar(o.pausaTodas, PAUSA_TODAS_MIN, PAUSA_TODAS_MAX) * 100) / 100
      : PADRAO.pausaTodas;
  const atalhoLido = typeof o.atalho === 'string' ? validarAtalho(o.atalho, plataforma) : null;
  const atalho = atalhoLido?.ok ? atalhoLido.acelerador : atalhoPadrao(plataforma);
  return { versao: 1, modelo, voz, velocidade, vozKokoro, fundoSolido: o.fundoSolido === true, palavrasAuto: o.palavrasAuto !== false, pausaTodas, atalho };
}

function vazio(s: string | undefined): string | null {
  const t = s?.trim();
  return t ? t : null;
}

export { VELOCIDADE_MAX, VELOCIDADE_MIN, VOZES_KOKORO };

export class ConfigMain {
  private readonly arquivoPrefs: string;
  private readonly arquivoSegredos: string;
  private readonly env: NodeJS.ProcessEnv;
  private readonly cofre: Cofre;
  private readonly plataforma: NodeJS.Platform;
  private prefs: PreferenciasArquivo;
  private segredos: SegredosArquivo;
  private motor: MotorVoz | null = null;
  private estadoAtalho: EstadoAtalho = 'ativo';

  constructor(op: OpcoesConfig) {
    this.arquivoPrefs = join(op.dir, 'preferencias.json');
    this.arquivoSegredos = join(op.dir, 'segredos.json');
    this.env = op.env ?? process.env;
    this.cofre = op.cofre;
    this.plataforma = op.plataforma ?? process.platform;
    this.prefs = normalizarPreferencias(lerJson(this.arquivoPrefs), this.plataforma);
    this.segredos = this.lerSegredos();
    // Qualquer segredo conhecido é mascarado nos logs.
    registrarSegredo(this.obterChaveClaude());
    registrarSegredo(this.obterFishChave());
    registrarSegredo(this.obterFishVoiceId());
    this.lerSessaoConta();
  }

  private lerSegredos(): SegredosArquivo {
    const bruto = lerJson(this.arquivoSegredos);
    if (typeof bruto !== 'object' || bruto === null) return {};
    const saida: SegredosArquivo = {};
    for (const campo of ['claude', 'fishChave', 'fishVoiceId', 'sessaoConta'] as const) {
      const v = (bruto as Record<string, unknown>)[campo];
      if (typeof v === 'string' && v) saida[campo] = v;
    }
    return saida;
  }

  private decifrarCampo(campo: CampoSegredo | CampoInterno): string | null {
    const guardado = this.segredos[campo];
    if (!guardado || !this.cofre.disponivel()) return null;
    try {
      return vazio(this.cofre.decifrar(Buffer.from(guardado, 'base64')));
    } catch {
      return null;
    }
  }

  // ---- leitura de segredos (só o main usa; nunca vão para o renderer) ----

  obterChaveClaude(): string | null {
    return vazio(this.env.ANTHROPIC_API_KEY) ?? this.decifrarCampo('claude');
  }

  origemChaveClaude(): OrigemChave {
    return this.origemDoCampo('claude', 'ANTHROPIC_API_KEY');
  }

  /** De onde vem o valor que está valendo: da variável de ambiente (tem prioridade) ou do cofre. */
  private origemDoCampo(campo: CampoSegredo, variavel: string): OrigemChave {
    if (vazio(this.env[variavel])) return 'ambiente';
    return this.decifrarCampo(campo) ? 'preferencias' : null;
  }

  obterFishChave(): string | null {
    return vazio(this.env.FISH_API_KEY) ?? this.decifrarCampo('fishChave');
  }

  obterFishVoiceId(): string | null {
    return vazio(this.env.FISH_VOICE_ID) ?? this.decifrarCampo('fishVoiceId');
  }

  // ---- preferências ----

  modeloEfetivo(): string {
    return vazio(this.env.AI_MODEL) ?? (this.prefs.modelo || MODELO_PADRAO);
  }

  get voz(): PreferenciaVoz {
    return this.prefs.voz;
  }
  get velocidade(): number {
    return this.prefs.velocidade;
  }
  get vozKokoro(): string {
    return this.prefs.vozKokoro;
  }
  get fundoSolido(): boolean {
    return this.prefs.fundoSolido;
  }
  get palavrasAuto(): boolean {
    return this.prefs.palavrasAuto;
  }
  get pausaTodas(): number {
    return this.prefs.pausaTodas;
  }
  get atalho(): string {
    return this.prefs.atalho;
  }
  get criptoDisponivel(): boolean {
    return this.cofre.disponivel();
  }

  registrarMotor(m: MotorVoz): void {
    this.motor = m;
  }

  /** O registro do atalho global avisa aqui como ficou (a tela de Preferências mostra). */
  registrarEstadoAtalho(e: EstadoAtalho): void {
    this.estadoAtalho = e;
  }

  salvarPreferencias(parcial: Partial<PreferenciasEditaveis>): void {
    this.prefs = normalizarPreferencias({ ...this.prefs, ...parcial }, this.plataforma);
    escreverJsonAtomico(this.arquivoPrefs, this.prefs);
  }

  /** O atalho não passa por `salvarPreferencias`: só vale depois de o sistema aceitar o registro. */
  salvarAtalho(acelerador: string): void {
    this.prefs = normalizarPreferencias({ ...this.prefs, atalho: acelerador }, this.plataforma);
    escreverJsonAtomico(this.arquivoPrefs, this.prefs);
  }

  // ---- segredos guardados ----

  salvarSegredo(campo: CampoSegredo, valorBruto: string): ResultadoSegredo {
    const valor = valorBruto.trim();
    if (!valor) return { ok: false, mensagem: 'O campo está vazio.' };
    if (valor.length > 400) return { ok: false, mensagem: 'O valor é grande demais para ser uma chave.' };
    if (!this.cofre.disponivel()) {
      return {
        ok: false,
        mensagem:
          'Este sistema não tem um cofre de senhas disponível, então não vou gravar a chave em texto puro. ' +
          'Defina a variável de ambiente da chave (ANTHROPIC_API_KEY, ou as da voz online, que estão no README) antes de abrir o app.',
      };
    }
    try {
      this.segredos[campo] = this.cofre.cifrar(valor).toString('base64');
      escreverJsonAtomico(this.arquivoSegredos, this.segredos);
    } catch {
      return { ok: false, mensagem: 'Não consegui guardar a chave com segurança. Tente de novo.' };
    }
    registrarSegredo(valor);
    return { ok: true };
  }

  removerSegredo(campo: CampoSegredo): void {
    delete this.segredos[campo];
    escreverJsonAtomico(this.arquivoSegredos, this.segredos);
  }

  // ---- sessão da conta (tokens do servidor): só o main enxerga ----

  /** Lê a sessão do cofre e registra os tokens como segredo (nunca vão para log). Null sem cofre ou sem login. */
  lerSessaoConta(): SessaoGuardada | null {
    const texto = this.decifrarCampo('sessaoConta');
    if (!texto) return null;
    try {
      const sessao = EsquemaSessaoGuardada.safeParse(JSON.parse(texto));
      if (!sessao.success) return null;
      registrarSegredo(sessao.data.tokenAcesso);
      registrarSegredo(sessao.data.tokenRenovacao);
      return sessao.data;
    } catch {
      return null;
    }
  }

  /** Guarda a sessão cifrada. false = sem cofre (ou falha ao gravar): o login vale só até fechar o app. */
  guardarSessaoConta(sessao: SessaoGuardada): boolean {
    registrarSegredo(sessao.tokenAcesso);
    registrarSegredo(sessao.tokenRenovacao);
    if (!this.cofre.disponivel()) return false;
    try {
      this.segredos.sessaoConta = this.cofre.cifrar(JSON.stringify(sessao)).toString('base64');
      escreverJsonAtomico(this.arquivoSegredos, this.segredos);
      return true;
    } catch {
      delete this.segredos.sessaoConta;
      return false;
    }
  }

  apagarSessaoConta(): void {
    if (!this.segredos.sessaoConta) return;
    delete this.segredos.sessaoConta;
    try {
      escreverJsonAtomico(this.arquivoSegredos, this.segredos);
    } catch {
      // Sem disco para gravar: a sessão já saiu da memória; na próxima abertura o login pode voltar, e o servidor o invalida.
    }
  }

  /** Visão para a tela: só estados, nunca valores. */
  publica(): ConfigPublica {
    return {
      modelo: vazio(this.env.AI_MODEL) ?? this.prefs.modelo,
      modeloPadrao: MODELO_PADRAO,
      modeloPorAmbiente: vazio(this.env.AI_MODEL) !== null,
      voz: this.prefs.voz,
      velocidade: this.prefs.velocidade,
      vozKokoro: this.prefs.vozKokoro,
      fundoSolido: this.prefs.fundoSolido,
      palavrasAuto: this.prefs.palavrasAuto,
      pausaTodas: this.prefs.pausaTodas,
      atalho: this.prefs.atalho,
      atalhoPadrao: atalhoPadrao(this.plataforma),
      atalhoEstado: this.estadoAtalho,
      chaveClaude: this.obterChaveClaude() ? 'configurada' : 'nao-configurada',
      chaveClaudeOrigem: this.origemChaveClaude(),
      fishChave: this.obterFishChave() ? 'configurada' : 'nao-configurada',
      fishChaveOrigem: this.origemDoCampo('fishChave', 'FISH_API_KEY'),
      fishVoiceId: this.obterFishVoiceId() ? 'configurado' : 'nao-configurado',
      fishVoiceIdOrigem: this.origemDoCampo('fishVoiceId', 'FISH_VOICE_ID'),
      criptoDisponivel: this.cofre.disponivel(),
      ultimoMotorVoz: this.motor,
      plataforma: this.plataforma,
    };
  }
}
