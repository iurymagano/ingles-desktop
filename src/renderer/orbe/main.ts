import '../comum/base.css';
import './orbe.css';
import { api } from '../comum/api';
import { h } from '../comum/dom';
import { icone } from '../comum/icones';

// A bolinha: um clique reabre o chat; arrastar (mais de 4px) só move a janela.
const LIMITE_ARRASTO_PX = 4;

const botao = h(
  'button',
  { class: 'orbe', type: 'button', 'aria-label': 'Abrir o chat de inglês', title: 'Abrir o chat (arraste para mover)' },
  icone('spk', 'orbe-ic'),
  h('span', { class: 'orbe-ponto' }),
);
document.getElementById('app')?.append(botao);

let inicio: { x: number; y: number } | null = null;
let ultimo = { x: 0, y: 0 };
let arrastando = false;

botao.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  botao.setPointerCapture(e.pointerId);
  inicio = { x: e.screenX, y: e.screenY };
  ultimo = { x: e.screenX, y: e.screenY };
  arrastando = false;
});

botao.addEventListener('pointermove', (e) => {
  if (!inicio) return;
  if (!arrastando && Math.hypot(e.screenX - inicio.x, e.screenY - inicio.y) > LIMITE_ARRASTO_PX) {
    arrastando = true;
    botao.classList.add('arrastando');
  }
  if (arrastando) {
    // A janela anda junto com o mouse, então se manda só o quanto o mouse andou na tela.
    api.orbe.arrastar(e.screenX - ultimo.x, e.screenY - ultimo.y);
    ultimo = { x: e.screenX, y: e.screenY };
  }
});

function terminar(e: PointerEvent, cancelado: boolean): void {
  if (!inicio) return;
  if (botao.hasPointerCapture(e.pointerId)) botao.releasePointerCapture(e.pointerId);
  const foiArrasto = arrastando;
  inicio = null;
  arrastando = false;
  botao.classList.remove('arrastando');
  if (foiArrasto) api.orbe.soltar();
  else if (!cancelado) api.orbe.clicar();
}
botao.addEventListener('pointerup', (e) => terminar(e, false));
botao.addEventListener('pointercancel', (e) => terminar(e, true));

// Teclado: Enter ou Espaço abrem o chat (o clique do mouse já foi tratado acima).
botao.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    api.orbe.clicar();
  }
});
