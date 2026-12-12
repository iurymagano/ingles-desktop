// Junta os `latest-mac.yml` do Mac Apple Silicon e do Mac Intel num só.
// O electron-builder gera um por arquitetura (cada job do release monta uma) e os dois têm o mesmo nome:
// se subissem direto para a release, o último a terminar apagaria o outro e a lista de arquivos ficaria pela metade.
// Uso: node scripts/juntar-latest-mac.cjs <saida.yml> <arm64.yml> <x64.yml>
const fs = require('node:fs');
const yaml = require('js-yaml');

function ler(texto, origem) {
  const dados = yaml.load(texto);
  if (!dados || typeof dados !== 'object' || typeof dados.version !== 'string' || !Array.isArray(dados.files) || dados.files.length === 0) {
    throw new Error(`${origem}: não parece um latest-mac.yml (faltam version e files).`);
  }
  for (const f of dados.files) {
    if (!f || typeof f.url !== 'string' || typeof f.sha512 !== 'string') {
      throw new Error(`${origem}: arquivo sem url ou sha512 na lista files.`);
    }
  }
  return dados;
}

/** Une os dois arquivos. A primeira entrada manda nos campos soltos (path, sha512), então passe a arm64 primeiro. */
function juntar(textoA, textoB, origemA = 'primeiro', origemB = 'segundo') {
  const a = ler(textoA, origemA);
  const b = ler(textoB, origemB);
  if (a.version !== b.version) {
    throw new Error(`As versões não batem: ${origemA} é ${a.version} e ${origemB} é ${b.version}.`);
  }
  const vistos = new Set();
  const files = [];
  for (const f of [...a.files, ...b.files]) {
    if (vistos.has(f.url)) continue;
    vistos.add(f.url);
    files.push(f);
  }
  const datas = [a.releaseDate, b.releaseDate].filter(Boolean).map(String).sort();
  const saida = { ...a, files };
  if (datas.length > 0) saida.releaseDate = datas[datas.length - 1];
  return yaml.dump(saida, { lineWidth: -1, noRefs: true, quotingType: "'" });
}

module.exports = { juntar };

if (require.main === module) {
  const [saida, arquivoA, arquivoB] = process.argv.slice(2);
  if (!saida || !arquivoA || !arquivoB) {
    console.error('Uso: node scripts/juntar-latest-mac.cjs <saida.yml> <arm64.yml> <x64.yml>');
    process.exit(2);
  }
  try {
    const texto = juntar(fs.readFileSync(arquivoA, 'utf8'), fs.readFileSync(arquivoB, 'utf8'), arquivoA, arquivoB);
    fs.writeFileSync(saida, texto);
    console.log(`latest-mac.yml com ${texto.split('\n').filter((l) => l.trim().startsWith('- url:')).length} arquivo(s) em ${saida}`);
  } catch (erro) {
    console.error(erro && erro.message ? erro.message : erro);
    process.exit(1);
  }
}
