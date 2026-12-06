// Gancho `afterPack` do electron-builder.
// O onnxruntime-node (usado pelo Kokoro) traz binários de macOS, Windows e Linux, em x64 e arm64,
// uns 210 MB no total. Aqui ficam só os do sistema e da arquitetura que estão sendo empacotados.
const fs = require('node:fs');
const path = require('node:path');

// Mesma ordem do enum `Arch` do electron-builder.
const ARQUITETURAS = ['ia32', 'x64', 'armv7l', 'arm64', 'universal'];

function pastaDeRecursos(contexto) {
  if (contexto.electronPlatformName === 'darwin') {
    const nomeApp = `${contexto.packager.appInfo.productFilename}.app`;
    return path.join(contexto.appOutDir, nomeApp, 'Contents', 'Resources');
  }
  return path.join(contexto.appOutDir, 'resources');
}

exports.default = async function depoisDeEmpacotar(contexto) {
  const sistema = contexto.electronPlatformName; // darwin | win32 | linux
  const arquitetura = ARQUITETURAS[contexto.arch];
  const bin = path.join(pastaDeRecursos(contexto), 'app.asar.unpacked', 'node_modules', 'onnxruntime-node', 'bin', 'napi-v3');

  // Se a pasta não está onde se espera, o Kokoro não funcionaria no app: melhor falhar o empacotamento.
  if (!fs.existsSync(bin)) {
    throw new Error(`onnxruntime-node não encontrado em ${bin}. Confira o asarUnpack do electron-builder.yml.`);
  }

  let apagados = 0;
  for (const so of fs.readdirSync(bin)) {
    const pastaSo = path.join(bin, so);
    for (const arq of fs.readdirSync(pastaSo)) {
      const serve = so === sistema && (arquitetura === 'universal' || arq === arquitetura);
      if (!serve) {
        fs.rmSync(path.join(pastaSo, arq), { recursive: true, force: true });
        apagados += 1;
      }
    }
    if (fs.readdirSync(pastaSo).length === 0) fs.rmSync(pastaSo, { recursive: true, force: true });
  }

  const sobrou = path.join(bin, sistema);
  if (!fs.existsSync(sobrou)) {
    throw new Error(`Depois da poda não sobrou binário do onnxruntime-node para ${sistema}/${arquitetura}.`);
  }
  console.log(`  • onnxruntime-node: ${apagados} pasta(s) de outros sistemas/arquiteturas removida(s); ficou ${sistema}/${arquitetura}`);
};
