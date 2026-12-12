// Teste de fumaça do app empacotado: abre o binário que o electron-builder gerou, em modo oculto e com
// pasta de dados temporária, e confere que ele sobe, desenha o chat, carrega os módulos nativos e se fecha sozinho.
// Uso: node scripts/fumaca.cjs [pasta-do-release] [--tempo=90]   (no Linux sem tela: xvfb-run -a node scripts/fumaca.cjs)
// Nunca toca nas preferências nem no cofre do usuário: INGLES_USERDATA aponta para uma pasta temporária.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const MARCA_OK = 'FUMACA_OK';
const MARCA_FALHA = 'FUMACA_FALHOU';
const NOME_MAC = 'Ingles Desktop';
const EXECUTAVEL_LINUX = 'ingles-desktop';

/** Onde o electron-builder deixa o app descompactado em cada sistema (`--dir` ou antes de montar o instalador). */
function candidatosDoBinario(pasta, plataforma, arquitetura) {
  if (plataforma === 'darwin') {
    // Em arm64 a pasta é `mac-arm64`; em x64 é só `mac`; no universal, `mac-universal`.
    const pastas = arquitetura === 'arm64' ? ['mac-arm64', 'mac-universal', 'mac'] : ['mac', 'mac-universal', 'mac-arm64'];
    return pastas.map((p) => path.join(pasta, p, `${NOME_MAC}.app`, 'Contents', 'MacOS', NOME_MAC));
  }
  if (plataforma === 'win32') {
    const pastas = arquitetura === 'arm64' ? ['win-arm64-unpacked', 'win-unpacked'] : ['win-unpacked', 'win-arm64-unpacked'];
    return pastas.map((p) => path.join(pasta, p, `${NOME_MAC}.exe`));
  }
  const pastas = arquitetura === 'arm64' ? ['linux-arm64-unpacked', 'linux-unpacked'] : ['linux-unpacked', 'linux-arm64-unpacked'];
  return pastas.map((p) => path.join(pasta, p, EXECUTAVEL_LINUX));
}

function localizarBinario(pasta, plataforma, arquitetura, existe = fs.existsSync) {
  return candidatosDoBinario(pasta, plataforma, arquitetura).find((c) => existe(c)) ?? null;
}

/** Variáveis do app em modo oculto: nenhuma janela aparece e nada do usuário é lido. */
function ambienteDaFumaca(base, pastaDados, arquivoResultado) {
  const env = { ...base };
  delete env.ELECTRON_RUN_AS_NODE;
  return {
    ...env,
    INGLES_TESTE: '1',
    INGLES_TESTE_OCULTO: '1',
    INGLES_FUMACA: '1',
    INGLES_FUMACA_ARQUIVO: arquivoResultado,
    INGLES_USERDATA: pastaDados,
    INGLES_COFRE: 'falso',
    INGLES_SERVIDOR_URL: '',
    ELECTRON_DISABLE_SECURITY_WARNINGS: '1',
  };
}

/** Argumentos do app: no Linux o sandbox do Chromium pede setuid, que um pacote recém-gerado não tem. */
function argumentosDoApp(plataforma) {
  return plataforma === 'linux' ? ['--no-sandbox', '--disable-gpu'] : [];
}

/** Decide o resultado a partir do que o app escreveu e de como terminou. */
function avaliar({ codigo, texto, estourou }) {
  if (estourou) return { ok: false, motivo: 'o app não se fechou sozinho a tempo' };
  const linhaFalha = texto.split('\n').find((l) => l.startsWith(MARCA_FALHA));
  if (linhaFalha) return { ok: false, motivo: linhaFalha };
  if (!texto.includes(MARCA_OK)) return { ok: false, motivo: `o app terminou (código ${codigo}) sem dizer ${MARCA_OK}` };
  if (codigo !== 0) return { ok: false, motivo: `disse ${MARCA_OK}, mas terminou com código ${codigo}` };
  return { ok: true, motivo: '' };
}

function rodar({ binario, plataforma, tempoMs, env }) {
  return new Promise((resolver) => {
    const filho = spawn(binario, argumentosDoApp(plataforma), { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let saida = '';
    let estourou = false;
    const guardar = (d) => {
      saida = (saida + d.toString()).slice(-20_000);
    };
    filho.stdout.on('data', guardar);
    filho.stderr.on('data', guardar);
    const relogio = setTimeout(() => {
      estourou = true;
      filho.kill('SIGKILL');
    }, tempoMs);
    filho.on('error', (erro) => {
      clearTimeout(relogio);
      resolver({ codigo: -1, saida: String(erro.message), estourou: false });
    });
    filho.on('close', (codigo) => {
      clearTimeout(relogio);
      resolver({ codigo, saida, estourou });
    });
  });
}

async function principal(argv) {
  const tempoArg = argv.find((a) => a.startsWith('--tempo='));
  const tempoMs = (tempoArg ? Number(tempoArg.slice('--tempo='.length)) : 90) * 1000;
  const pasta = path.resolve(argv.find((a) => !a.startsWith('--')) ?? 'release');
  const binario = localizarBinario(pasta, process.platform, process.arch);
  if (!binario) {
    console.error(`${MARCA_FALHA}: não achei o app empacotado em ${pasta} (rode o electron-builder antes).`);
    return 1;
  }
  const temporaria = fs.mkdtempSync(path.join(os.tmpdir(), 'ingles-fumaca-'));
  const arquivo = path.join(temporaria, 'resultado.txt');
  try {
    const env = ambienteDaFumaca(process.env, path.join(temporaria, 'dados'), arquivo);
    console.log(`Abrindo ${path.relative(process.cwd(), binario)} em modo oculto...`);
    const inicio = Date.now();
    const { codigo, saida, estourou } = await rodar({ binario, plataforma: process.platform, tempoMs, env });
    const texto = (fs.existsSync(arquivo) ? fs.readFileSync(arquivo, 'utf8') : '') + saida;
    const { ok, motivo } = avaliar({ codigo, texto, estourou });
    if (!ok) {
      // Quando o próprio app explicou a falha, a linha dele já basta; senão mostra o fim do que ele escreveu.
      console.error(motivo.startsWith(MARCA_FALHA) ? motivo : `${MARCA_FALHA}: ${motivo}\n${texto.split('\n').slice(-15).join('\n')}`);
      return 1;
    }
    console.log(`${MARCA_OK}: abriu, carregou o chat e os módulos nativos e fechou sozinho em ${((Date.now() - inicio) / 1000).toFixed(1)} s.`);
    return 0;
  } finally {
    fs.rmSync(temporaria, { recursive: true, force: true });
  }
}

module.exports = { candidatosDoBinario, localizarBinario, ambienteDaFumaca, argumentosDoApp, avaliar, MARCA_OK, MARCA_FALHA };

if (require.main === module) {
  principal(process.argv.slice(2)).then(
    (codigo) => process.exit(codigo),
    (erro) => {
      console.error(`${MARCA_FALHA}: ${erro && erro.message ? erro.message : erro}`);
      process.exit(1);
    },
  );
}
