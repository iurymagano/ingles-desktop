import { chaveDoTermo } from '../../shared/texto';
import { erroPedePreferencias } from '../../shared/rotulos';
import type { ErroTutor, RespostaTutor } from '../../shared/tipos';
import { api } from '../comum/api';
import { avisar } from '../comum/aviso';
import { botaoAudio } from '../comum/botao-audio';
import { botaoMicrofone } from '../comum/controle-microfone';
import { botaoRepetir } from '../comum/controle-repetir';
import { linhaVelocidade } from '../comum/controle-velocidade';
import { h } from '../comum/dom';
import { icone } from '../comum/icones';
import { palavras } from './palavras-store';

const SUGESTOES: ReadonlyArray<{ texto: string; idioma: string }> = [
  { texto: 'Nice to meet you', idioma: 'inglês' },
  { texto: 'Como eu peço a conta no restaurante?', idioma: 'português' },
  { texto: "I'm looking forward to it", idioma: 'inglês' },
];

const LIMITE_ENTRADA = 500;
const ALTURA_MAX_CAIXA = 120;

interface Conversa {
  n: number;
  entrada: string;
  estado: 'carregando' | 'ok' | 'erro';
  resposta?: RespostaTutor;
  erro?: ErroTutor;
  bolha: HTMLElement;
  resp: HTMLElement;
}

export interface AbaChat {
  el: HTMLElement;
  focar(): void;
  /** Traduz e explica este texto como se tivesse sido digitado (atalho global com texto copiado). */
  explicar(texto: string): void;
}

export function criarAbaChat(): AbaChat {
  const conversas: Conversa[] = [];
  let proximo = 1;
  let ocupado = false;

  const feed = h('div', { class: 'feed', role: 'log', 'aria-live': 'polite', 'aria-label': 'Conversa' });
  const vazio = criarVazio((t) => void enviar(t));
  const caixa = h('textarea', {
    class: 'caixa-texto',
    rows: 1,
    maxlength: LIMITE_ENTRADA,
    placeholder: 'Digite uma frase em inglês ou português',
    'aria-label': 'Frase para traduzir e explicar',
    spellcheck: 'false',
    autocomplete: 'off',
  });
  const enviarBtn = h(
    'button',
    { class: 'enviar', type: 'submit', 'aria-label': 'Enviar', title: 'Enviar (Enter)', disabled: true },
    icone('send'),
  );
  const form = h('form', { class: 'box', autocomplete: 'off' }, caixa, enviarBtn);
  const el = h('section', { class: 'aba', id: 'aba-chat', role: 'tabpanel', 'aria-label': 'Chat' }, vazio, feed, linhaVelocidade(), form);
  feed.hidden = true;

  function atualizarEnvio(): void {
    enviarBtn.disabled = ocupado || caixa.value.trim().length === 0;
  }

  function ajustarAltura(): void {
    caixa.style.height = 'auto';
    caixa.style.height = `${Math.min(caixa.scrollHeight, ALTURA_MAX_CAIXA)}px`;
  }

  caixa.addEventListener('input', () => {
    ajustarAltura();
    atualizarEnvio();
  });
  caixa.addEventListener('keydown', (e) => {
    // Enter envia; Shift+Enter quebra a linha; durante a composição (IME) Enter só confirma o texto.
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      form.requestSubmit();
    }
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    void enviar(caixa.value);
  });

  async function enviar(textoBruto: string): Promise<void> {
    const texto = textoBruto.replace(/\s+/g, ' ').trim();
    if (!texto || ocupado) return;
    caixa.value = '';
    ajustarAltura();
    vazio.hidden = true;
    feed.hidden = false;

    const n = proximo++;
    const bolha = h('div', { class: 'me' }, texto);
    const resp = h('div', { class: 'resp' });
    const c: Conversa = { n, entrada: texto, estado: 'carregando', bolha, resp };
    conversas.push(c);
    feed.append(bolha, resp);
    await consultar(c);
  }

  async function consultar(c: Conversa): Promise<void> {
    ocupado = true;
    atualizarEnvio();
    c.estado = 'carregando';
    desenhar(c);
    feed.scrollTop = feed.scrollHeight;
    try {
      const r = await api.tutor.perguntar(c.entrada);
      if (r.ok) {
        c.estado = 'ok';
        c.resposta = r.resposta;
      } else {
        c.estado = 'erro';
        c.erro = r.erro;
      }
    } catch {
      c.estado = 'erro';
      c.erro = { codigo: 'desconhecido', mensagem: 'Algo deu errado. Tente de novo.', tentarDeNovo: true };
    }
    ocupado = false;
    atualizarEnvio();
    desenhar(c);
    // A resposta começa no topo da área visível, para ler do começo.
    c.bolha.scrollIntoView({ block: 'start' });
    if (c.estado === 'erro') caixa.focus();
  }

  function desenhar(c: Conversa): void {
    c.resp.replaceChildren(
      c.estado === 'carregando' ? carregando() : c.estado === 'erro' && c.erro ? erro(c, c.erro) : resposta(c),
    );
    atualizarMarcadores();
  }

  function carregando(): HTMLElement {
    return h(
      'div',
      { class: 'pensando', role: 'status', 'aria-label': 'Preparando a explicação' },
      h('span', { class: 'ponto' }),
      h('span', { class: 'ponto' }),
      h('span', { class: 'ponto' }),
      h('span', { class: 'so-leitor' }, 'Preparando a explicação...'),
    );
  }

  function erro(c: Conversa, e: ErroTutor): HTMLElement {
    const acoes: HTMLElement[] = [];
    if (erroPedePreferencias(e.codigo)) {
      acoes.push(
        h('button', { class: 'btn', type: 'button', onclick: () => void api.estado.abrirPreferencias() }, 'Abrir Preferências'),
      );
    }
    if (e.tentarDeNovo) {
      acoes.push(
        h(
          'button',
          { class: 'btn primario', type: 'button', onclick: () => void consultar(c) },
          'Tentar de novo',
        ),
      );
    }
    return h(
      'div',
      { class: 'erro', role: 'alert' },
      h('div', { class: 'erro-t' }, icone('alerta'), h('span', null, e.mensagem)),
      acoes.length > 0 ? h('div', { class: 'erro-acoes' }, ...acoes) : null,
    );
  }

  function resposta(c: Conversa): HTMLElement {
    const r = c.resposta;
    if (!r) return h('div');
    const id = `${c.n}`;
    return h(
      'div',
      { class: 'ans' },
      h(
        'div',
        { class: 'phrase' },
        h('b', { lang: 'en' }, r.frase_en),
        botaoMicrofone(`frase:${id}`, r.frase_en),
        botaoRepetir(`frase:${id}`, r.frase_en),
        botaoAudio(`frase:${id}`, r.frase_en, 'Ouvir a frase inteira', true),
      ),
      h('div', { class: 'tr' }, r.traducao_pt),
      r.trechos.length > 0 ? h('div', { class: 'sec' }, 'Por trechos') : null,
      r.trechos.length > 0
        ? h(
            'div',
            { class: 'parts' },
            ...r.trechos.map((t, i) =>
              h(
                'div',
                { class: 'part' },
                h(
                  'div',
                  { class: 'part-t' },
                  h('b', { lang: 'en' }, t.en),
                  ' ',
                  h('em', null, `= ${t.pt}`),
                  t.nota ? h('small', { class: 'nota' }, t.nota) : null,
                ),
                h(
                  'div',
                  { class: 'acts' },
                  botaoMarcador(t.en, t.pt, r.frase_en),
                  botaoMicrofone(`trecho:${id}:${i}`, t.en),
                  botaoAudio(`trecho:${id}:${i}`, t.en, `Ouvir: ${t.en}`),
                ),
              ),
            ),
          )
        : null,
      r.exemplos.length > 0 ? h('div', { class: 'sec' }, 'Exemplos') : null,
      ...r.exemplos.map((x, i) =>
        h(
          'div',
          { class: 'ex' },
          h('div', { class: 'ex-t' }, h('span', { lang: 'en' }, x.en), h('small', null, x.pt)),
          h(
            'div',
            { class: 'acts' },
            botaoMarcador(x.en, x.pt, r.frase_en),
            botaoMicrofone(`ex:${id}:${i}`, x.en),
            botaoRepetir(`ex:${id}:${i}`, x.en),
            botaoAudio(`ex:${id}:${i}`, x.en, `Ouvir: ${x.en}`),
          ),
        ),
      ),
    );
  }

  function botaoMarcador(termo: string, traducao: string, fraseOrigem: string): HTMLButtonElement {
    const b = h(
      'button',
      {
        class: 'sv',
        type: 'button',
        'data-chave': chaveDoTermo(termo),
        'data-termo': termo,
        onclick: () => void alternarMarcador(termo, traducao, fraseOrigem),
      },
      icone('bm'),
    );
    pintarMarcador(b);
    return b;
  }

  async function alternarMarcador(termo: string, traducao: string, fraseOrigem: string): Promise<void> {
    try {
      const salvo = palavras.porTermo(termo);
      if (salvo) await api.palavras.remover(salvo.id);
      else await api.palavras.salvar({ termo, traducao, fraseOrigem });
      await palavras.recarregar();
    } catch {
      avisar('Não consegui salvar agora. Tente de novo.');
    }
  }

  function pintarMarcador(b: HTMLButtonElement): void {
    const termo = b.dataset.termo ?? '';
    const salvo = palavras.porTermo(termo) !== undefined;
    b.classList.toggle('on', salvo);
    b.setAttribute('aria-pressed', String(salvo));
    const rotulo = salvo ? `Tirar das palavras salvas: ${termo}` : `Salvar nas palavras: ${termo}`;
    b.setAttribute('aria-label', rotulo);
    b.title = rotulo;
  }

  function atualizarMarcadores(): void {
    for (const b of el.querySelectorAll<HTMLButtonElement>('button.sv[data-chave]')) pintarMarcador(b);
  }
  palavras.aoMudar(atualizarMarcadores);

  atualizarEnvio();
  return {
    el,
    focar: () => caixa.focus(),
    explicar: (texto) => {
      if (!ocupado) {
        void enviar(texto);
        return;
      }
      // O tutor ainda responde outra frase: deixa o texto na caixa, pronto para enviar.
      caixa.value = texto;
      ajustarAltura();
      atualizarEnvio();
      caixa.focus();
    },
  };
}

function criarVazio(aoEscolher: (texto: string) => void): HTMLElement {
  return h(
    'div',
    { class: 'empty' },
    h(
      'div',
      null,
      h('h2', null, 'Escreva uma frase.', h('br'), 'Entenda cada pedaço.'),
      h('p', null, 'Digite em inglês ou em português. Você recebe a tradução, a explicação por trechos e exemplos, tudo com áudio.'),
    ),
    h(
      'div',
      { class: 'sug' },
      ...SUGESTOES.map((s) =>
        h(
          'button',
          { type: 'button', onclick: () => aoEscolher(s.texto) },
          h('span', null, s.texto),
          h('small', null, s.idioma),
        ),
      ),
    ),
  );
}
