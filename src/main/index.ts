import { join } from 'node:path';
import { config as carregarEnv } from 'dotenv';
import { app, globalShortcut, safeStorage, session, systemPreferences } from 'electron';
import { CANAL } from '../shared/canais';
import { Bandeja } from './bandeja';
import { cofreDeTeste, cofreDoElectron } from './cofre';
import { ConfigMain } from './config';
import { ArmazemJanelas } from './estado-janelas';
import { ServicoFala, falaFalsaAtiva } from './fala';
import { criarMotorWhisper } from './fala/whisper';
import { registrarIpc } from './ipc';
import { Janelas } from './janelas';
import { pedirPermissaoMicrofone, permissaoConcedida } from './microfone';
import { RepositorioPalavras } from './palavras';
import { ServicoVoz } from './voz';
import { criarMotorKokoro } from './voz/kokoro';
import { resumoSeguroDeErro } from './tutor/sanitizar';

const modoTeste = process.env.INGLES_TESTE === '1';

// Em desenvolvimento a chave pode vir de um .env local (ignorado pelo git). Nunca nos testes
// (para um .env real do desenvolvedor não entrar no e2e) nem no app empacotado.
if (!app.isPackaged && !modoTeste) {
  carregarEnv({ path: join(app.getAppPath(), '.env'), quiet: true });
}

// Pasta de dados própria nos testes, para não tocar nos dados reais do usuário.
if (modoTeste && process.env.INGLES_USERDATA) {
  app.setPath('userData', process.env.INGLES_USERDATA);
}

app.setName('Inglês Desktop');

// INGLES_FALA=falsa: além do reconhecedor falso, o Chromium entrega um microfone de mentira (um bipe),
// para os testes passarem pela captura de verdade sem hardware e sem pedido de permissão.
if (falaFalsaAtiva()) app.commandLine.appendSwitch('use-fake-device-for-media-stream');

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  void iniciar();
}

/** Ícones da bandeja: ao lado do código em desenvolvimento, em `extraResources` no app empacotado. */
function pastaIcones(): string {
  return app.isPackaged ? join(process.resourcesPath, 'resources') : join(app.getAppPath(), 'resources');
}

async function iniciar(): Promise<void> {
  await app.whenReady();

  // Tudo negado (câmera, notificações...), exceto gravar áudio na janela do chat; o handler que
  // libera o microfone é instalado mais abaixo, quando as janelas já existem.
  session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  session.defaultSession.setPermissionCheckHandler(() => false);

  const dados = app.getPath('userData');
  // INGLES_COFRE (só em modo de teste): "falso" cifra de mentira; "indisponivel" simula um Linux sem keyring.
  const cofre =
    modoTeste && process.env.INGLES_COFRE === 'falso'
      ? cofreDeTeste()
      : modoTeste && process.env.INGLES_COFRE === 'indisponivel'
        ? cofreDeTeste(false)
        : cofreDoElectron(safeStorage);
  const config = new ConfigMain({ dir: dados, cofre });
  const palavras = new RepositorioPalavras(dados);
  const armazem = new ArmazemJanelas(dados);

  const janelas = new Janelas({
    config,
    armazem,
    preload: join(__dirname, '../preload/index.js'),
    pastaRenderer: join(__dirname, '../renderer'),
    urlDev: process.env.ELECTRON_RENDERER_URL,
    modoTeste,
  });

  const voz = new ServicoVoz({
    config,
    kokoro: criarMotorKokoro({
      dirModelos: process.env.INGLES_MODELOS || join(dados, 'modelos'),
      aoStatus: (s) => janelas.enviarParaTodas(CANAL.vozStatus, s),
    }),
  });

  const fala = new ServicoFala({
    whisper: criarMotorWhisper({
      dirModelos: process.env.INGLES_MODELOS || join(dados, 'modelos'),
      aoStatus: (s) => janelas.enviarParaTodas(CANAL.falaStatus, s),
    }),
  });

  const doChat = (id: number | undefined): boolean => id !== undefined && janelas.janelaChat?.webContents.id === id;
  session.defaultSession.setPermissionRequestHandler((wc, permissao, cb, detalhes) =>
    cb(permissaoConcedida({ permissao, tipos: 'mediaTypes' in detalhes ? detalhes.mediaTypes : undefined, doChat: doChat(wc?.id), quadroPrincipal: detalhes.isMainFrame })),
  );
  session.defaultSession.setPermissionCheckHandler((wc, permissao, _origem, detalhes) =>
    permissaoConcedida({ permissao, tipos: 'mediaType' in detalhes && detalhes.mediaType ? [detalhes.mediaType] : undefined, doChat: doChat(wc?.id), quadroPrincipal: detalhes.isMainFrame }),
  );

  registrarIpc({
    janelas,
    config,
    palavras,
    voz,
    fala,
    microfone: () => pedirPermissaoMicrofone({ plataforma: process.platform, sistema: systemPreferences, falsa: falaFalsaAtiva() }),
  });

  const bandeja = new Bandeja(janelas, pastaIcones(), () => app.quit());
  bandeja.criar();

  // Atalho global: Option+Espaço no mac, Ctrl+Alt+Espaço nos outros (Alt+Espaço abre o menu da janela no Windows).
  const atalho = process.platform === 'darwin' ? 'Alt+Space' : 'Control+Alt+Space';
  try {
    if (!modoTeste && globalShortcut.register(atalho, () => janelas.alternarChat())) bandeja.definirAtalho(atalho);
  } catch (erro) {
    console.error(`[app] não consegui registrar o atalho: ${resumoSeguroDeErro(erro)}`);
  }

  app.dock?.hide();
  janelas.iniciar();
  setTimeout(() => voz.preaquecer(), 1500);

  app.on('second-instance', () => janelas.abrirChat());
  app.on('before-quit', () => {
    janelas.prepararSaida();
    voz.parar();
    armazem.gravar();
  });
  app.on('will-quit', () => {
    globalShortcut.unregisterAll();
    bandeja.destruir();
  });
  // O app vive na bandeja: fechar as janelas não encerra.
  app.on('window-all-closed', () => undefined);

  if (modoTeste) {
    (globalThis as unknown as { __ingles: unknown }).__ingles = { janelas, bandeja, config, palavras, voz, fala };
  }
}
