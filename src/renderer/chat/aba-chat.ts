import { TEXTO_GRATIS_SEM_CARTAO } from '../../shared/conta-textos';
import { segmentarCorrecao } from '../../shared/correcao';
import type { ErroTutor, RespostaCorrecao, RespostaTutor } from '../../shared/tipos';
import { api } from '../comum/api';
import { avisar } from '../comum/aviso';
import { botaoAudio } from '../comum/botao-audio';
import { botaoMicrofone } from '../comum/controle-microfone';
import { botaoRepetir } from '../comum/controle-repetir';
import { linhaVelocidade } from '../comum/controle-velocidade';
import { h } from '../comum/dom';
import { icone } from '../comum/icones';
import { ajustarAlturaCaixa } from './caixa-texto';
import { ERRO_DESCONHECIDO, blocoErro, pensando } from './erro';
import { botaoMarcador } from './marcador';
import { navegacao } from './navegacao';
import { dicasDosTrechos, linhaTrecho } from './trecho';

const SUGESTOES: ReadonlyArray<{ texto: string; idioma: string }> = [
  { texto: 'Nice to meet you', idioma: 'inglês' },
  { texto: 'Como eu peço a conta no restaurante?', idioma: 'português' },
  { texto: "I'm looking forward to it", idioma: 'inglês' },
];

const LIMITE_ENTRADA = 500;
const LIMITE_CORRECAO = 1000;
type Modo = 'explicar' | 'corrigir';

interface Conversa {
  n: number;
  tipo: Modo;
  entrada: string;
  estado: 'carregando' | 'ok' | 'erro';
  resposta?: RespostaTutor;
  correcao?: RespostaCorrecao;
  erro?: ErroTutor;
  bolha: HTMLElement;
  resp: HTMLElement;
}

export interface AbaChat {
  el: HTMLElement;
  focar(): void;
  /** Traduz e explica este texto como se tivesse sido digitado (atalho global com texto copiado). */
  explicar(texto: string): void;
  /** Sem conta e sem chave própria: mostra "Entre para usar o tutor" e trava a caixa de texto. */
  definirAcesso(precisaEntrar: boolean): void;
}

export function criarAbaChat(): AbaChat {
  const conversas: Conversa[] = [];
  let proximo = 1;
  let ocupado = false;
  let modo: Modo = 'explicar';
  let semAcesso = false;

  const feed = h('div', { class: 'feed', role: 'log', 'aria-live': 'polite', 'aria-label': 'Conversa' });
  const vazio = criarVazio((t) => void enviar(t));
  const botaoEntrar = h('button', { class: 'btn primario g', type: 'button', onclick: () => navegacao.entrar() }, 'Entrar');
  const precisaEntrar = h(
    'div',
    { class: 'empty', hidden: true },
    h('div', null, h('h2', null, 'Entre para usar o tutor.'), h('p', null, `Crie sua conta com o e-mail. ${TEXTO_GRATIS_SEM_CARTAO}`)),
    h(
      'div',
      { class: 'vazio-acoes' },
      botaoEntrar,
      h('button', { class: 'link', type: 'button', onclick: () => void api.estado.abrirPreferencias('chave') }, 'Usar minha chave da Anthropic'),
    ),
  );
  const velocidade = linhaVelocidade();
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
  const botaoModo = (rotulo: string, valor: Modo) =>
    h('button', { class: 'tab', type: 'button', role: 'radio', 'data-modo': valor, onclick: () => definirModo(valor) }, rotulo);
  const chipExplicar = botaoModo('Explicar', 'explicar');
  const chipCorrigir = botaoModo('Corrigir texto', 'corrigir');
  const chips = h('div', { class: 'modo' }, h('div', { class: 'tabs', role: 'radiogroup', 'aria-label': 'O que fazer com o texto' }, chipExplicar, chipCorrigir));
  const el = h('section', { class: 'aba', id: 'aba-chat', role: 'tabpanel', 'aria-label': 'Chat' }, vazio, precisaEntrar, feed, chips, velocidade, form);
  function definirModo(novo: Modo): void {
    modo = novo;
    const corrigir = novo === 'corrigir';
    for (const [chip, ativo] of [
      [chipExplicar, !corrigir],
      [chipCorrigir, corrigir],
    ] as const) {
      chip.classList.toggle('on', ativo);
      chip.setAttribute('aria-checked', String(ativo));
    }
    caixa.setAttribute('maxlength', String(corrigir ? LIMITE_CORRECAO : LIMITE_ENTRADA));
    caixa.setAttribute('aria-label', corrigir ? 'Texto para corrigir' : 'Frase para traduzir e explicar');
    placeholder();
    ajustarAltura();
    if (!semAcesso) caixa.focus();
  }
  definirModo('explicar');

  function placeholder(): void {
    const texto = semAcesso
      ? 'Entre para escrever'
      : modo === 'corrigir'
        ? 'Cole aqui o texto em inglês para corrigir'
        : 'Digite uma frase em inglês ou português';
    caixa.setAttribute('placeholder', texto);
  }

  /** Qual das três coisas aparece: o bloco "Entre", as sugestões da primeira vez ou a conversa. */
  function desenharTela(): void {
    precisaEntrar.hidden = !semAcesso;
    vazio.hidden = semAcesso || conversas.length > 0;
    feed.hidden = semAcesso || conversas.length === 0;
    chips.hidden = semAcesso;
    velocidade.hidden = semAcesso;
    form.classList.toggle('off', semAcesso);
    caixa.disabled = semAcesso;
    placeholder();
  }
  desenharTela();

  function atualizarEnvio(): void {
    enviarBtn.disabled = semAcesso || ocupado || caixa.value.trim().length === 0;
  }

  function ajustarAltura(): void {
    ajustarAlturaCaixa(caixa);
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
    const tipo = modo;
    // Para corrigir, as quebras de linha do texto contam; para explicar, é uma frase só.
    const texto = tipo === 'corrigir' ? textoBruto.replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim() : textoBruto.replace(/\s+/g, ' ').trim();
    if (!texto || ocupado || semAcesso) return;
    caixa.value = '';
    ajustarAltura();

    const n = proximo++;
    const bolha = h('div', { class: tipo === 'corrigir' ? 'me longo' : 'me' }, texto);
    const resp = h('div', { class: 'resp' });
    const c: Conversa = { n, tipo, entrada: texto, estado: 'carregando', bolha, resp };
    conversas.push(c);
    feed.append(bolha, resp);
    desenharTela();
    await consultar(c);
  }

  async function consultar(c: Conversa): Promise<void> {
    ocupado = true;
    atualizarEnvio();
    c.estado = 'carregando';
    desenhar(c);
    feed.scrollTop = feed.scrollHeight;
    try {
      if (c.tipo === 'corrigir') {
        const r = await api.tutor.corrigir(c.entrada);
        if (r.ok) {
          c.estado = 'ok';
          c.correcao = r.resposta;
        } else {
          c.estado = 'erro';
          c.erro = r.erro;
        }
      } else {
        const r = await api.tutor.perguntar(c.entrada);
        if (r.ok) {
          c.estado = 'ok';
          c.resposta = r.resposta;
        } else {
          c.estado = 'erro';
          c.erro = r.erro;
        }
      }
    } catch {
      c.estado = 'erro';
      c.erro = ERRO_DESCONHECIDO;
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
      c.estado === 'carregando'
        ? pensando(c.tipo === 'corrigir' ? 'Corrigindo o texto...' : 'Preparando a explicação...')
        : c.estado === 'erro' && c.erro
          ? erro(c, c.erro)
          : c.tipo === 'corrigir'
            ? correcao(c)
            : resposta(c),
    );
  }

  function erro(c: Conversa, e: ErroTutor): HTMLElement {
    return blocoErro(e, () => void consultar(c));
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
        botaoMicrofone(`frase:${id}`, r.frase_en, { dicaDoTutor: dicasDosTrechos(r.trechos) }),
        botaoRepetir(`frase:${id}`, r.frase_en),
        botaoAudio(`frase:${id}`, r.frase_en, 'Ouvir a frase inteira', true),
      ),
      h('div', { class: 'tr' }, r.traducao_pt),
      r.trechos.length > 0 ? h('div', { class: 'sec' }, 'Por trechos') : null,
      r.trechos.length > 0
        ? h(
            'div',
            { class: 'parts' },
            ...r.trechos.map((t, i) => linhaTrecho(t, `trecho:${id}:${i}`, r.frase_en)),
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

  function correcao(c: Conversa): HTMLElement {
    const r = c.correcao;
    if (!r) return h('div');
    const igual = r.mudancas.length === 0;
    const rotuloCopiar = h('span', null, 'Copiar texto corrigido');
    const copiar = h('button', { class: 'copiar', type: 'button' }, icone('copiar'), rotuloCopiar);
    copiar.addEventListener('click', () => {
      void api
        .copiar(r.texto_corrigido)
        .then(() => {
          copiar.classList.add('feito');
          rotuloCopiar.textContent = 'Copiado';
          setTimeout(() => {
            copiar.classList.remove('feito');
            rotuloCopiar.textContent = 'Copiar texto corrigido';
          }, 2000);
        })
        .catch(() => avisar('Não consegui copiar agora. Tente de novo.'));
    });
    const texto = h(
      'p',
      { class: 'corrigido', lang: 'en' },
      ...segmentarCorrecao(r.texto_corrigido, r.mudancas).map((s) => (s.novo ? h('mark', { class: 'novo' }, s.texto) : s.texto)),
    );
    return h(
      'div',
      { class: 'ans' },
      h('div', { class: 'cartao-texto' }, h('div', { class: 'sec' }, 'Texto corrigido'), texto, igual ? h('p', { class: 'sem-mudanca' }, 'Seu texto já está natural. Não precisei mudar nada.') : null, copiar),
      igual ? null : h('div', { class: 'sec' }, 'O que mudou'),
      igual
        ? null
        : h(
            'div',
            { class: 'mudancas' },
            ...r.mudancas.map((m) =>
              h(
                'div',
                { class: 'mudanca' },
                h('div', { class: 'troca', lang: 'en' }, h('del', null, m.antes), icone('direita'), h('ins', null, m.depois)),
                h('p', null, m.porque_pt),
              ),
            ),
          ),
    );
  }

  atualizarEnvio();
  return {
    el,
    focar: () => (semAcesso ? botaoEntrar : caixa).focus(),
    definirAcesso: (precisa) => {
      if (precisa === semAcesso) return;
      semAcesso = precisa;
      desenharTela();
      atualizarEnvio();
    },
    explicar: (texto) => {
      // Sem acesso o texto não vai a lugar nenhum: o bloco "Entre" já está na tela.
      if (semAcesso) {
        botaoEntrar.focus();
        return;
      }
      // O atalho é sempre "explicar", mesmo que o chip tenha ficado em "Corrigir texto".
      if (modo !== 'explicar') definirModo('explicar');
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
