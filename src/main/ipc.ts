import { type IpcMainEvent, type IpcMainInvokeEvent, clipboard, ipcMain } from 'electron';
import { z } from 'zod';
import { CANAL } from '../shared/canais';
import type { ConfigPublica, ResultadoSegredo, Trecho } from '../shared/tipos';
import type { ConfigMain } from './config';
import type { Janelas } from './janelas';
import type { RepositorioPalavras } from './palavras';
import { conversar, corrigir, perguntar } from './tutor';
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
  })
  .partial()
  .strict();
const CampoSchema = z.enum(['claude', 'fishChave', 'fishVoiceId']);
const MotorSchema = z.enum(['kokoro', 'fish', 'sistema', 'say', 'spd-say', 'espeak-ng', 'powershell', 'falsa']);

interface Deps {
  janelas: Janelas;
  config: ConfigMain;
  palavras: RepositorioPalavras;
  voz: ServicoVoz;
}

/** Registra todos os canais IPC. O renderer nunca recebe segredo: só estados. */
export function registrarIpc({ janelas, config, palavras, voz }: Deps): void {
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
    return publica;
  };

  tratar(CANAL.estadoObter, () => janelas.estado());
  tratar(CANAL.estadoBolinha, (ligada: unknown) => janelas.definirBolinha(z.boolean().parse(ligada)));
  tratar(CANAL.chatFechar, () => janelas.fecharChat());
  tratar(CANAL.prefsAbrir, () => janelas.abrirPreferencias());

  /** Salvamento automático: o que o Claude explicou entra nas Palavras, sem duplicar, se a preferência estiver ligada. */
  const guardarTrechos = (fraseOrigem: string, trechos: readonly Trecho[]): void => {
    if (!config.palavrasAuto || trechos.length === 0) return;
    palavras.salvarLote(
      fraseOrigem,
      trechos.map((t) => ({ termo: t.en, traducao: t.pt })),
    );
  };

  tratar(CANAL.tutorPerguntar, async (texto: unknown) => {
    const r = await perguntar(Texto.parse(texto), config);
    if (r.ok) guardarTrechos(r.resposta.frase_en, r.resposta.trechos);
    return r;
  });
  tratar(CANAL.tutorConversar, async (pedido: unknown) => {
    const dado = PedidoConversaSchema.parse(pedido);
    const r = await conversar(dado, config);
    // A origem da palavra é o que a pessoa escreveu ("como eu digo...?"), que é o que ela vai reconhecer.
    if (r.ok && r.resposta.ajuda) guardarTrechos(dado.mensagem.trim() || r.resposta.ajuda.frase_en, r.resposta.ajuda.trechos);
    return r;
  });
  tratar(CANAL.tutorCorrigir, (texto: unknown) => corrigir(TextoLongo.parse(texto), config));
  tratar(CANAL.copiar, (texto: unknown) => {
    clipboard.writeText(TextoLongo.parse(texto));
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
