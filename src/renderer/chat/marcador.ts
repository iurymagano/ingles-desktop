import { chaveDoTermo } from '../../shared/texto';
import { api } from '../comum/api';
import { avisar } from '../comum/aviso';
import { h } from '../comum/dom';
import { icone } from '../comum/icones';
import { palavras } from './palavras-store';

/**
 * Marcador de um trecho: aceso quando a palavra está salva (o salvamento é automático, então
 * costuma estar). Clicar tira das palavras; clicar de novo põe de volta.
 */
export function botaoMarcador(termo: string, traducao: string, fraseOrigem: string): HTMLButtonElement {
  const b = h(
    'button',
    {
      class: 'sv',
      type: 'button',
      'data-chave': chaveDoTermo(termo),
      'data-termo': termo,
      onclick: () => void alternar(termo, traducao, fraseOrigem),
    },
    icone('bm'),
  );
  pintar(b);
  return b;
}

async function alternar(termo: string, traducao: string, fraseOrigem: string): Promise<void> {
  try {
    const salvo = palavras.porTermo(termo);
    if (salvo) await api.palavras.remover(salvo.id);
    else await api.palavras.salvar({ termo, traducao, fraseOrigem });
    await palavras.recarregar();
  } catch {
    avisar('Não consegui salvar agora. Tente de novo.');
  }
}

function pintar(b: HTMLButtonElement): void {
  const termo = b.dataset.termo ?? '';
  const salvo = palavras.porTermo(termo) !== undefined;
  b.classList.toggle('on', salvo);
  b.setAttribute('aria-pressed', String(salvo));
  const rotulo = salvo ? `Tirar das palavras salvas: ${termo}` : `Salvar nas palavras: ${termo}`;
  b.setAttribute('aria-label', rotulo);
  b.title = rotulo;
}

// Um ouvinte só para a tela inteira: todos os marcadores acompanham a lista.
palavras.aoMudar(() => {
  for (const b of document.querySelectorAll<HTMLButtonElement>('button.sv[data-chave]')) pintar(b);
});

/** Repinta os marcadores de um trecho recém-desenhado. */
export function atualizarMarcadores(raiz: ParentNode = document): void {
  for (const b of raiz.querySelectorAll<HTMLButtonElement>('button.sv[data-chave]')) pintar(b);
}
