import { type IpcMainEvent, type IpcMainInvokeEvent, app, clipboard, ipcMain } from 'electron';
import { z } from 'zod';
import { CANAL } from '../shared/canais';
import { MAX_AMOSTRAS_FALA } from '../shared/audio-pcm';
import type { ResultadoAtalho } from '../shared/atalho';
import type { EstadoAtualizacao } from '../shared/atualizacao';
import { type ConfigPublica, type PermissaoMicrofone, type ResultadoSegredo, SECOES_PREFS, TELAS_CHAT, type Trecho } from '../shared/tipos';
import type { ConfigMain } from './config';
import type { ServicoConta } from './conta/servico';
import type { ServicoFala } from './fala';
import type { Janelas } from './janelas';
import type { RepositorioPalavras } from './palavras';
import { conversar, corrigir, perguntar } from './tutor';
import { resumoSeguroDeErro } from './tutor/sanitizar';
import type { ServicoVoz } from './voz';

const Texto = z.string().max(2000);
const TextoLongo = z.string().max(4000);
const PedidoConversaSchema = z.object({
  tema: z.string().max(40),
  historico: z.array(z.object({ papel: z.string().max(20), texto: z.string().max(4000) })).max(200),
  mensagem: z.string().max(2000),
});
const RespostaRevisaoSchema = z.enum(['errei', 'dificil', 'sabia']);
const NovaPalavraSchema = z.object({
  termo: z.string().max(400),
  traducao: z.string().max(600),
  fraseOrigem: z.string().max(1200),
});
const PreferenciasSchema = z
  .object({
    modelo: z.string().max(100),
    voz: z.enum(['auto', 'kokoro', 'fish', 'sistema']),
    velocidade: z.number().finite(),
    vozKokoro: z.string().max(40),
    fundoSolido: z.boolean(),
    palavrasAuto: z.boolean(),
    pausaTodas: z.number().finite(),
  })
  .partial()
  .strict();
/** Áudio do microfone: PCM float mono a 16 kHz, dentro do limite de duração. */
const AmostrasSchema = z.custom<Float32Array>((v) => v instanceof Float32Array && v.length > 0 && v.length <= MAX_AMOSTRAS_FALA, 'áudio inválido');
const EmailSchema = z.string().max(254);
const CodigoSchema = z.string().max(20);
const PlanoPagoSchema = z.enum(['pro', 'fluente']);
const CicloSchema = z.enum(['mensal', 'anual']);
const SecaoPrefsSchema = z.enum(SECOES_PREFS);
const TelaChatSchema = z.enum(TELAS_CHAT);
const CampoSchema = z.enum(['claude', 'fishChave', 'fishVoiceId']);
const MotorSchema = z.enum(['kokoro', 'fish', 'sistema', 'say', 'spd-say', 'espeak-ng', 'powershell', 'falsa']);

interface Deps {
  janelas: Janelas;
  config: ConfigMain;
  palavras: RepositorioPalavras;
  voz: ServicoVoz;
  fala: ServicoFala;
  conta: ServicoConta;
  atualizacao: { estado(): EstadoAtualizacao; executar(): void };
  /** Pede ao sistema a permissão do microfone (só ao clicar no botão). */
  microfone(): Promise<PermissaoMicrofone>;
  atalho: {
    definir(texto: string): ResultadoAtalho;
    pegarPendente(): string | null;
  };
}

/** Registra todos os canais IPC. O renderer nunca recebe segredo: só estados. */
export function registrarIpc({ janelas, config, palavras, voz, fala, conta, atualizacao, microfone, atalho }: Deps): void {
  /** Só aceita mensagens vindas das nossas próprias janelas. */
  const nossa = (e: IpcMainEvent | IpcMainInvokeEvent): boolean =>
    [janelas.janelaChat, janelas.janelaOrbe, janelas.janelaPrefs].some((w) => w?.webContents.id === e.sender.id);

  const tratar = <A extends unknown[], R>(canal: string, fn: (...args: A) => R | Promise<R>) => {
    ipcMain.handle(canal, async (e, ...args) => {
      if (!nossa(e)) throw new Error('origem não permitida');
      return fn(...(args as A));
    });
  };

  const avisarConfig = (): ConfigPublica => {
    const publica = config.publica();
    janelas.enviarParaTodas(CANAL.configMudou, publica);
    // Chave própria entrando ou saindo muda quem atende o tutor (o `modo` da conta).
    conta.notificar();
    return publica;
  };

  tratar(CANAL.estadoObter, () => janelas.estado());
  tratar(CANAL.estadoBolinha, (ligada: unknown) => janelas.definirBolinha(z.boolean().parse(ligada)));
  tratar(CANAL.chatFechar, () => janelas.fecharChat());
  tratar(CANAL.chatAbrir, (tela: unknown) => janelas.abrirChat(TelaChatSchema.optional().parse(tela)));
  tratar(CANAL.chatTelaPendente, () => janelas.pegarTelaChat());
  tratar(CANAL.prefsAbrir, (secao: unknown) => janelas.abrirPreferencias(SecaoPrefsSchema.optional().parse(secao)));
  tratar(CANAL.prefsSecaoPendente, () => janelas.pegarSecaoPrefs());

  /** Salvamento automático: o que o Claude explicou entra nas Palavras, sem duplicar, se a preferência estiver ligada. */
  const guardarTrechos = (fraseOrigem: string, trechos: readonly Trecho[]): void => {
    if (!config.palavrasAuto || trechos.length === 0) return;
    try {
      palavras.salvarLote(
        fraseOrigem,
        trechos.map((t) => ({ termo: t.en, traducao: t.pt })),
      );
    } catch (erro) {
      // Disco cheio ou sem permissão: a explicação já chegou, o salvamento é só um bônus. Não derruba a resposta.
      console.error(`[palavras] não consegui salvar os trechos: ${resumoSeguroDeErro(erro)}`);
    }
  };

  tratar(CANAL.tutorPerguntar, async (texto: unknown) => {
    const r = await perguntar(Texto.parse(texto), config, process.env, conta, app.isPackaged);
    if (r.ok) guardarTrechos(r.resposta.frase_en, r.resposta.trechos);
    return r;
  });
  tratar(CANAL.tutorConversar, async (pedido: unknown) => {
    const dado = PedidoConversaSchema.parse(pedido);
    const r = await conversar(dado, config, process.env, conta, app.isPackaged);
    // A origem da palavra é o que a pessoa escreveu ("como eu digo...?"), que é o que ela vai reconhecer.
    if (r.ok && r.resposta.ajuda) guardarTrechos(dado.mensagem.trim() || r.resposta.ajuda.frase_en, r.resposta.ajuda.trechos);
    return r;
  });
  tratar(CANAL.tutorCorrigir, (texto: unknown) => corrigir(TextoLongo.parse(texto), config, process.env, conta, app.isPackaged));
  tratar(CANAL.copiar, (texto: unknown) => {
    clipboard.writeText(TextoLongo.parse(texto));
  });

  tratar(CANAL.contaObter, () => conta.estado());
  tratar(CANAL.contaAtualizar, () => conta.atualizar());
  tratar(CANAL.contaPedirCodigo, (email: unknown) => conta.pedirCodigo(EmailSchema.parse(email)));
  tratar(CANAL.contaEntrar, (email: unknown, codigo: unknown) => conta.entrar(EmailSchema.parse(email), CodigoSchema.parse(codigo)));
  tratar(CANAL.contaSair, () => conta.sair());
  tratar(CANAL.contaAssinar, (plano: unknown, ciclo: unknown) => conta.assinar(PlanoPagoSchema.parse(plano), CicloSchema.parse(ciclo)));
  tratar(CANAL.contaGerenciar, () => conta.gerenciar());
  tratar(CANAL.contaCancelar, () => conta.cancelar());
  tratar(CANAL.contaExcluir, () => conta.excluir());

  tratar(CANAL.atualizacaoObter, () => atualizacao.estado());
  tratar(CANAL.atualizacaoExecutar, () => {
    atualizacao.executar();
  });

  tratar(CANAL.palavrasListar, () => palavras.listar());
  tratar(CANAL.palavrasSalvar, (nova: unknown) => palavras.salvar(NovaPalavraSchema.parse(nova)));
  tratar(CANAL.palavrasRevisar, (id: unknown, resposta: unknown) =>
    palavras.revisar(z.string().max(100).parse(id), RespostaRevisaoSchema.parse(resposta)),
  );
  tratar(CANAL.palavrasRemover, (id: unknown) => {
    palavras.remover(z.string().max(100).parse(id));
  });

  tratar(CANAL.vozFalar, (texto: unknown) => voz.falar(Texto.parse(texto)));
  tratar(CANAL.vozFalarNativo, (texto: unknown) => voz.falarNativo(Texto.parse(texto)));
  tratar(CANAL.vozParar, () => voz.parar());

  tratar(CANAL.falaReconhecer, (amostras: unknown) => fala.reconhecer(AmostrasSchema.parse(amostras)));
  tratar(CANAL.falaPreparar, () => fala.preparar());
  tratar(CANAL.falaMicrofone, () => microfone());

  tratar(CANAL.atalhoDefinir, (texto: unknown): ResultadoAtalho => {
    const antes = config.publica().atalhoEstado;
    const r = atalho.definir(z.string().max(80).parse(texto));
    // Recusa não muda nada para a tela (o motivo vai na resposta): só avisa quando a configuração mudou.
    if (r.ok || config.publica().atalhoEstado !== antes) avisarConfig();
    return r;
  });
  tratar(CANAL.atalhoPendente, () => atalho.pegarPendente());

  tratar(CANAL.configObter, () => config.publica());
  tratar(CANAL.configSalvar, (parcial: unknown) => {
    const antes = config.fundoSolido;
    config.salvarPreferencias(PreferenciasSchema.parse(parcial));
    const publica = avisarConfig();
    if (config.fundoSolido !== antes) janelas.recriarChatSeNecessario();
    return publica;
  });
  tratar(CANAL.configSegredo, (campo: unknown, valor: unknown): ResultadoSegredo => {
    const r = config.salvarSegredo(CampoSchema.parse(campo), z.string().max(1000).parse(valor));
    avisarConfig();
    return r;
  });
  tratar(CANAL.configRemoverSegredo, (campo: unknown) => {
    config.removerSegredo(CampoSchema.parse(campo));
    return avisarConfig();
  });

  // Mensagens sem resposta (o renderer só avisa).
  ipcMain.on(CANAL.vozMotor, (e, motor: unknown) => {
    if (!nossa(e)) return;
    const m = MotorSchema.safeParse(motor);
    if (m.success) {
      config.registrarMotor(m.data);
      avisarConfig();
    }
  });
  ipcMain.on(CANAL.orbeClicar, (e) => {
    if (nossa(e)) janelas.definirBolinha(false);
  });
  ipcMain.on(CANAL.orbeArrastar, (e, dx: unknown, dy: unknown) => {
    if (!nossa(e)) return;
    const x = z.number().finite().safeParse(dx);
    const y = z.number().finite().safeParse(dy);
    if (x.success && y.success) janelas.moverBolinha(x.data, y.data);
  });
  ipcMain.on(CANAL.orbeSoltar, (e) => {
    if (nossa(e)) janelas.soltarBolinha();
  });

  palavras.aoAlterar((itens) => janelas.enviarParaTodas(CANAL.palavrasMudou, itens));
}
