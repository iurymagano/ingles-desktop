// Ícones em SVG inline (traço 1.8, 24x24), os mesmos símbolos do protótipo do designer.
const CAMINHOS = {
  spk: '<path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  min: '<path d="M6 12h12"/>',
  send: '<path d="M12 19V5M5 12l7-7 7 7"/>',
  chk: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  bm: '<path d="M7 4h10v16l-5-3.5L7 20z"/>',
  srch: '<circle cx="11" cy="11" r="6"/><path d="m20 20-4.5-4.5"/>',
  play: '<path d="M7 5l12 7-12 7z"/>',
  stop: '<rect x="6.5" y="6.5" width="11" height="11" rx="2"/>',
  mais: '<path d="M12 5v14M5 12h14"/>',
  abaixo: '<path d="m6 9 6 6 6-6"/>',
  voltar: '<path d="m15 6-6 6 6 6"/>',
  copiar: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/>',
  okc: '<circle cx="12" cy="12" r="8.5"/><path d="m8.5 12.3 2.4 2.4 4.6-5"/>',
  direita: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  spd: '<path d="M4 17a8 8 0 0 1 16 0"/><path d="M12 17l3.6-4.6"/>',
  rep: '<path d="M17 3l3.5 3.5L17 10"/><path d="M3.5 11.5V10A3.5 3.5 0 0 1 7 6.5h13.5"/><path d="M7 21l-3.5-3.5L7 14"/><path d="M20.5 12.5V14a3.5 3.5 0 0 1-3.5 3.5H3.5"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/>',
  atualizar: '<path d="M20 12a8 8 0 1 1-2.5-5.8"/><path d="M20 4v5h-5"/>',
  alerta: '<path d="M12 4 2.8 19.5h18.4z"/><path d="M12 10v4.5M12 17.2v.1"/>',
} as const;

export type NomeIcone = keyof typeof CAMINHOS;

const NS = 'http://www.w3.org/2000/svg';

export function icone(nome: NomeIcone, classe = ''): SVGSVGElement {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', `ic ${classe}`.trim());
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  // Strings fixas deste arquivo: nunca recebem texto de fora.
  svg.innerHTML = CAMINHOS[nome];
  return svg;
}

/** Troca o desenho de um ícone já criado (play vira parar, por exemplo). */
export function trocarIcone(svg: SVGElement, nome: NomeIcone): void {
  svg.innerHTML = CAMINHOS[nome];
}
