import type { AjudaConversa, CorrecaoConversa, MensagemConversa, RespostaConversa, ResultadoConversa, Tema } from '../../shared/tipos';
import { partirNegrito } from '../../shared/negrito';
import { api } from '../comum/api';
import { botaoAudio } from '../comum/botao-audio';
import { botaoMicrofone } from '../comum/controle-microfone';
import { botaoRepetir } from '../comum/controle-repetir';
import { botaoVelocidade } from '../comum/controle-velocidade';
import { h } from '../comum/dom';
import { icone } from '../comum/icones';
import { ERRO_DESCONHECIDO, blocoErro, pensando } from './erro';
import { dicasDosTrechos, linhaTrecho } from './trecho';

const TEMAS: ReadonlyArray<{ id: Tema; nome: string; descricao: string }> = [
  { id: 'livre', nome: 'Livre', descricao: 'Qualquer assunto do dia a dia' },
  { id: 'restaurante', nome: 'Restaurante', descricao: 'Pedir, perguntar e pagar a conta' },
  { id: 'trabalho', nome: 'Trabalho', descricao: 'Reuniões, colegas e e-mails' },
  { id: 'viagem', nome: 'Viagem', descricao: 'Aeroporto, hotel e passeios' },
];

const LIMITE_ENTRADA = 500;
const ALTURA_MAX_CAIXA = 120;
/** Só as últimas mensagens vão ao tutor (o main também limita; aqui evita mandar à toa). */
const MAX_HISTORICO = 12;

export interface AbaConversa {
  el: HTMLElement;
  focar(): void;
}

export function criarAbaConversa(): AbaConversa {
  let tema: Tema = 'livre';
  const historico: MensagemConversa[] = [];
  let ocupado = false;
  /** Sobe a cada conversa nova: respostas que chegam depois de "Nova conversa" são ignoradas. */
  let geracao = 0;
  let contador = 0;

  // ---- tela de início (escolher o tema) ----
  const cartoes = TEMAS.map((t) =>
    h(
      'button',
      { class: 'tema-cartao', type: 'button', role: 'radio', 'data-tema': t.id, onclick: () => escolher(t.id) },
      h('b', null, t.nome),
      h('span', null, t.descricao),
    ),
  );
  const comecar = h('button', { class: 'cta', type: 'button', onclick: () => void iniciar(tema) }, 'Começar conversa');
  const inicio = h(
    'div',
    { class: 'conv-inicio' },
    h(
      'div',
      null,
      h('h2', null, 'Sobre o que vamos conversar?'),
      h('p', null, 'Escolha um tema. O parceiro puxa o assunto em inglês e você responde. Se travar, pergunte em português.'),
    ),
    h('div', { class: 'temas', role: 'radiogroup', 'aria-label': 'Tema da conversa' }, ...cartoes),
    h('div', { class: 'espaco' }),
    comecar,
  );

  // ---- conversa ----
  const chips = TEMAS.map((t) =>
    h('button', { class: 'chip-tema', type: 'button', role: 'radio', 'data-tema': t.id, onclick: () => trocarTema(t.id) }, t.nome),
  );
  const nova = h('button', { class: 'nova', type: 'button', onclick: () => zerar() }, icone('mais'), h('span', null, 'Nova conversa'));
  const topo = h(
    'div',
    { class: 'conv-topo' },
    h('div', { class: 'conv-linha' }, h('span', { class: 'sec' }, 'Tema'), h('div', { class: 'conv-linha-acoes' }, botaoVelocidade(), nova)),
    h('div', { class: 'chips', role: 'radiogroup', 'aria-label': 'Tema da conversa' }, ...chips),
  );
  const feed = h('div', { class: 'feed', role: 'log', 'aria-live': 'polite', 'aria-label': 'Conversa com o parceiro' });
  const caixa = h('textarea', {
    class: 'caixa-texto',
    rows: 1,
    maxlength: LIMITE_ENTRADA,
    placeholder: 'Responda em inglês ou pergunte em português',
    'aria-label': 'Sua mensagem na conversa',
    spellcheck: 'false',
    autocomplete: 'off',
  });
  const enviarBtn = h('button', { class: 'enviar', type: 'submit', 'aria-label': 'Enviar', title: 'Enviar (Enter)', disabled: true }, icone('send'));
  const form = h('form', { class: 'box', autocomplete: 'off' }, caixa, enviarBtn);
  const conversa = h('div', { class: 'conv', hidden: true }, topo, feed, form);
  const el = h('section', { class: 'aba', id: 'aba-conversa', role: 'tabpanel', 'aria-label': 'Conversa', hidden: true }, inicio, conversa);

  function marcarTema(): void {
    for (const b of [...cartoes, ...chips]) {
      const ativo = b.dataset.tema === tema;
      b.classList.toggle('on', ativo);
      b.setAttribute('aria-checked', String(ativo));
    }
  }
  function escolher(novo: Tema): void {
    tema = novo;
    marcarTema();
  }
  marcarTema();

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
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      form.requestSubmit();
    }
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    void enviar();
  });

  /** "Nova conversa": zera tudo e volta à escolha do tema. */
  function zerar(): void {
    geracao++;
    ocupado = false;
    historico.length = 0;
    feed.replaceChildren();
    caixa.value = '';
    ajustarAltura();
    atualizarEnvio();
    conversa.hidden = true;
    inicio.hidden = false;
    comecar.focus();
  }

  function trocarTema(novo: Tema): void {
    if (novo === tema) return;
    escolher(novo);
    void iniciar(novo);
  }

  /** Começa do zero no tema: o parceiro abre a conversa. */
  async function iniciar(novoTema: Tema): Promise<void> {
    escolher(novoTema);
    geracao++;
    ocupado = false;
    historico.length = 0;
    feed.replaceChildren();
    inicio.hidden = true;
    conversa.hidden = false;
    await turno('');
  }

  async function enviar(): Promise<void> {
    const texto = caixa.value.replace(/\s+/g, ' ').trim();
    if (!texto || ocupado) return;
    caixa.value = '';
    ajustarAltura();
    await turno(texto);
  }

  /** Um turno: a mensagem da pessoa (se houver), depois o que o parceiro devolve. */
  async function turno(mensagem: string): Promise<void> {
    const bolha = mensagem ? h('div', { class: 'bolha-aluno' }, mensagem) : null;
    const resp = h('div', { class: 'conv-resp' });
    if (bolha) feed.append(bolha);
    feed.append(resp);
    await executar(mensagem, bolha ?? resp, resp, geracao);
  }

  async function executar(mensagem: string, ancora: HTMLElement, resp: HTMLElement, minha: number): Promise<void> {
    ocupado = true;
    atualizarEnvio();
    resp.replaceChildren(pensando('O parceiro está respondendo...'));
    feed.scrollTop = feed.scrollHeight;
    let r: ResultadoConversa;
    try {
      r = await api.tutor.conversar({ tema, historico: historico.slice(-MAX_HISTORICO), mensagem });
    } catch {
      r = { ok: false, erro: ERRO_DESCONHECIDO };
    }
    if (minha !== geracao) return;
    ocupado = false;
    atualizarEnvio();
    if (!r.ok) {
      resp.replaceChildren(blocoErro(r.erro, () => void executar(mensagem, ancora, resp, minha)));
      caixa.focus();
      return;
    }
    if (mensagem) historico.push({ papel: 'aluno', texto: mensagem });
    historico.push({ papel: 'parceiro', texto: r.resposta.parceiro_en });
    resp.replaceChildren(...desenharResposta(r.resposta, mensagem));
    // Começa no que a pessoa escreveu (ou na fala de abertura), para ler do começo.
    ancora.scrollIntoView({ block: 'start' });
    caixa.focus();
  }

  function desenharResposta(r: RespostaConversa, mensagem: string): HTMLElement[] {
    const n = ++contador;
    const saida: HTMLElement[] = [];
    if (r.correcao) saida.push(cartaoCorrecao(r.correcao, n));
    if (r.ajuda) saida.push(cartaoAjuda(r.ajuda, n, mensagem));
    saida.push(falaParceiro(r, n));
    return saida;
  }

  function falaParceiro(r: RespostaConversa, n: number): HTMLElement {
    const traducao = h('p', { class: 'trad', hidden: true }, r.parceiro_pt);
    const rotulo = h('span', null, 'ver tradução');
    const ver = h('button', { class: 'ver-trad', type: 'button', 'aria-expanded': 'false' }, icone('abaixo'), rotulo);
    ver.addEventListener('click', () => {
      const abrir = traducao.hidden;
      traducao.hidden = !abrir;
      ver.setAttribute('aria-expanded', String(abrir));
      rotulo.textContent = abrir ? 'ocultar tradução' : 'ver tradução';
    });
    return h(
      'div',
      { class: 'parceiro' },
      h(
        'div',
        { class: 'bolha-parceiro' },
        h('span', { lang: 'en' }, r.parceiro_en),
        h(
          'div',
          { class: 'acts' },
          botaoMicrofone(`conv:${n}:fala`, r.parceiro_en),
          botaoRepetir(`conv:${n}:fala`, r.parceiro_en),
          botaoAudio(`conv:${n}:fala`, r.parceiro_en, 'Ouvir a fala do parceiro'),
        ),
      ),
      ver,
      traducao,
    );
  }

  function cartaoCorrecao(c: CorrecaoConversa, n: number): HTMLElement {
    return h(
      'div',
      { class: 'cartao', 'data-cartao': 'correcao' },
      h('div', { class: 'cartao-rotulo' }, 'Mais natural'),
      h(
        'div',
        { class: 'cartao-frase' },
        h('b', { lang: 'en' }, c.frase_en),
        h(
          'div',
          { class: 'acts' },
          botaoMicrofone(`conv:${n}:corr`, c.frase_en),
          botaoRepetir(`conv:${n}:corr`, c.frase_en),
          botaoAudio(`conv:${n}:corr`, c.frase_en, 'Ouvir a frase corrigida'),
        ),
      ),
      h('p', { class: 'cartao-porque' }, ...partirNegrito(c.porque_pt).map((p) => (p.negrito ? h('b', null, p.texto) : p.texto))),
    );
  }

  function cartaoAjuda(a: AjudaConversa, n: number, mensagem: string): HTMLElement {
    return h(
      'div',
      { class: 'cartao', 'data-cartao': 'ajuda' },
      h('div', { class: 'cartao-rotulo' }, 'Ajuda'),
      h(
        'div',
        { class: 'cartao-frase' },
        h('span', { class: 'cartao-ajuda-t' }, h('b', { lang: 'en' }, a.frase_en), ' ', h('em', null, `= ${a.traducao_pt}`)),
        h(
          'div',
          { class: 'acts' },
          botaoMicrofone(`conv:${n}:ajuda`, a.frase_en, { dicaDoTutor: dicasDosTrechos(a.trechos) }),
          botaoRepetir(`conv:${n}:ajuda`, a.frase_en),
          botaoAudio(`conv:${n}:ajuda`, a.frase_en, 'Ouvir a frase inteira'),
        ),
      ),
      ...a.trechos.map((t, i) => linhaTrecho(t, `conv:${n}:trecho:${i}`, mensagem || a.frase_en)),
    );
  }

  atualizarEnvio();
  return {
    el,
    focar: () => (conversa.hidden ? comecar : caixa).focus(),
  };
}
