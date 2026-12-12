// Gera os ícones do app a partir de SVG (desenho do designer: balão com "EN", traço de 1.7 em grade 24).
// Uso: node scripts/gerar-icones.mjs   (precisa do pacote `sharp`, que está nas devDependencies)
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const recursos = join(raiz, 'resources');
const build = join(raiz, 'build');
mkdirSync(recursos, { recursive: true });
mkdirSync(build, { recursive: true });

const LARANJA = '#F5933B';
const TINTA_ESCURA = '#1A0E02';

/** O balão com "EN" (mesma geometria do designer, telas/icone-en.svg), desenhado só com traço. */
const balao = (traco, largura) =>
  `<g fill="none" stroke="${traco}" stroke-width="${largura}" stroke-linecap="round" stroke-linejoin="round">` +
  '<path d="M6.5 3.5h11a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4H12l-4.5 3.5V17.5h-1a4 4 0 0 1-4-4v-6a4 4 0 0 1 4-4z"/>' +
  '<path d="M10.6 8H7.2v5h3.4M7.2 10.5h2.8M13.2 13V8l4.4 5V8"/></g>';

/** Ícone de bandeja: só o balão, num quadrado transparente. */
const svgBandeja = (traco, largura) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${balao(traco, largura)}</svg>`;

/** Ícone do app: quadrado arredondado escuro com um disco laranja e o balão em tinta escura. */
const svgApp = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">
  <defs>
    <linearGradient id="fundo" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#26262B"/><stop offset="1" stop-color="#101012"/>
    </linearGradient>
  </defs>
  <rect x="100" y="100" width="824" height="824" rx="190" fill="url(#fundo)"/>
  <rect x="100.75" y="100.75" width="822.5" height="822.5" rx="189" fill="none" stroke="rgba(255,255,255,.10)" stroke-width="1.5"/>
  <circle cx="512" cy="512" r="250" fill="${LARANJA}"/>
  <g transform="translate(512 512) scale(17.5) translate(-12 -12.25)">${balao(TINTA_ESCURA, 1.7)}</g>
</svg>`;

async function png(svg, tamanho, arquivo, grade = 24) {
  // density alta: o SVG é rasterizado grande e só depois reduzido, o que deixa o traço nítido.
  const saida = await sharp(Buffer.from(svg), { density: 72 * Math.max(1, (tamanho * 4) / grade) })
    .resize(tamanho, tamanho)
    .png()
    .toBuffer();
  writeFileSync(arquivo, saida);
  console.log(`${arquivo.replace(`${raiz}/`, '')}  ${tamanho}x${tamanho}  ${saida.length} bytes`);
}

// macOS: imagem "template" = preto com transparência; o sistema pinta de acordo com a barra de menus.
await png(svgBandeja('#000000', 1.7), 16, join(recursos, 'bandejaTemplate.png'));
await png(svgBandeja('#000000', 1.7), 32, join(recursos, 'bandejaTemplate@2x.png'));
// Windows e Linux: colorido (laranja), que lê bem em barras claras e escuras.
await png(svgBandeja(LARANJA, 1.9), 32, join(recursos, 'bandeja.png'));
// Ícone do app (o electron-builder converte para .icns e .ico).
await png(svgApp, 1024, join(build, 'icon.png'), 1024);
