import { player } from './audio';
import { avisar } from './aviso';
import { h } from './dom';
import { icone, trocarIcone } from './icones';

/** Um botão de áudio: toca o texto em inglês; clicar de novo enquanto toca para. */
export function botaoAudio(id: string, texto: string, rotulo: string, grande = false): HTMLButtonElement {
  return h(
    'button',
    {
      class: grande ? 'au grande' : 'au',
      type: 'button',
      'data-audio-id': id,
      'aria-label': rotulo,
      title: rotulo,
      onclick: () => void alternar(id, texto),
    },
    icone('spk'),
  );
}

export async function alternar(id: string, texto: string): Promise<boolean> {
  if (player.tocandoId === id) {
    player.parar();
    return false;
  }
  const r = await player.tocar(id, texto);
  if (r.resultado === 'erro') avisar(r.mensagem ?? 'Não consegui tocar o áudio.');
  return r.resultado === 'ok';
}

/** Os botões acendem (e viram "parar") enquanto a própria fala toca. */
player.aoMudar((id) => {
  for (const b of document.querySelectorAll<HTMLButtonElement>('button[data-audio-id]')) {
    const toca = id !== null && b.dataset.audioId === id;
    if (b.classList.contains('tocando') === toca) continue;
    b.classList.toggle('tocando', toca);
    b.setAttribute('aria-pressed', String(toca));
    const svg = b.querySelector('svg');
    if (svg) trocarIcone(svg, toca ? 'stop' : 'spk');
  }
});
