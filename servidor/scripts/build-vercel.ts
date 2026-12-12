/**
 * Empacota o servidor para a Vercel no formato "Build Output API v3": uma única função Node, com
 * tudo (inclusive os módulos de ../src, fora desta pasta) dentro de um arquivo só.
 *
 * Por que não deixar a Vercel empacotar sozinha: o servidor importa o contrato (src/shared) e o tutor
 * (src/main/tutor), que moram na pasta de cima. Com o diretório raiz do projeto em `servidor/`, o
 * empacotador padrão da Vercel não enxerga a pasta de cima. O esbuild enxerga, e junta tudo.
 *
 * Uso: `npm run build:vercel` (grava em .vercel/output) ou `tsx scripts/build-vercel.ts <pasta>`.
 */
import { build, type Plugin } from 'esbuild';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ_SERVIDOR = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Os arquivos de ../src importam pacotes como `zod` e `@anthropic-ai/sdk`. Na Vercel só existe o
 * node_modules de `servidor/`, então todo import "solto" feito por um arquivo de fora é procurado aqui.
 */
function pacotesDoServidor(): Plugin {
  return {
    name: 'pacotes-do-servidor',
    setup(esbuild) {
      esbuild.onResolve({ filter: /^[^./]/ }, (args) => {
        if (args.pluginData?.desviado || args.kind === 'entry-point' || args.path.startsWith('node:')) return undefined;
        const importadorFora = relative(RAIZ_SERVIDOR, args.importer).startsWith('..');
        if (!importadorFora) return undefined;
        return esbuild.resolve(args.path, { kind: args.kind, resolveDir: RAIZ_SERVIDOR, pluginData: { desviado: true } });
      });
    },
  };
}

export async function construir(saida: string): Promise<string> {
  const funcao = join(saida, 'functions', 'api.func');
  await rm(saida, { recursive: true, force: true });
  await mkdir(funcao, { recursive: true });

  await build({
    entryPoints: [join(RAIZ_SERVIDOR, 'src', 'vercel.ts')],
    outfile: join(funcao, 'index.mjs'),
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'esm',
    legalComments: 'none',
    logLevel: 'warning',
    plugins: [pacotesDoServidor()],
    // Reserva do plugin: o que ele não desviar também é procurado só no node_modules do servidor.
    nodePaths: [join(RAIZ_SERVIDOR, 'node_modules')],
    // Alguns pacotes (CommonJS) usam require(); no formato ESM ele precisa ser criado.
    banner: { js: "import { createRequire as __criarRequire } from 'node:module';\nconst require = __criarRequire(import.meta.url);" },
  });

  await writeFile(
    join(funcao, '.vc-config.json'),
    JSON.stringify({ runtime: 'nodejs22.x', handler: 'index.mjs', launcherType: 'Nodejs', shouldAddHelpers: false, maxDuration: 60 }, null, 2) + '\n',
  );
  // Toda rota vai para a mesma função; o Hono resolve o caminho.
  await writeFile(
    join(saida, 'config.json'),
    JSON.stringify({ version: 3, routes: [{ src: '/(.*)', dest: '/api' }] }, null, 2) + '\n',
  );
  return join(funcao, 'index.mjs');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const saida = resolve(process.argv[2] ?? join(RAIZ_SERVIDOR, '.vercel', 'output'));
  construir(saida).then(
    (arquivo) => process.stdout.write(`Função da Vercel pronta em ${relative(process.cwd(), arquivo) || arquivo}\n`),
    (erro: unknown) => {
      process.stderr.write(`Falhou ao empacotar: ${erro instanceof Error ? erro.message : String(erro)}\n`);
      process.exit(1);
    },
  );
}
