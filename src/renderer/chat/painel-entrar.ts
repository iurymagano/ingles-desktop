import type { EstadoConta } from '../../shared/conta';
import {
  ESPERA_REENVIO_S,
  TEXTO_EMAIL_INVALIDO,
  TEXTO_SEM_SERVIDOR,
  dicaDoBloqueio,
  erroDeEntrar,
  rotuloDoReenvio,
  segundosAte,
} from '../../shared/conta-fluxos';
import type { EtapaEntrar } from '../../shared/conta-fluxos';
import { emailValido, soDigitosDoCodigo } from '../../shared/conta-textos';
import { api } from '../comum/api';
import { h } from '../comum/dom';
import { icone } from '../comum/icones';

export interface OpcoesPainelEntrar {
  /** "Sua sessão acabou. Entre de novo." e afins, no alto do painel. */
  aviso?: string;
  /** "Voltar" no passo do e-mail: sai do painel e volta para a aba. */
  aoVoltar: () => void;
  /** Entrou: o chat volta para a aba com a conta carregada. */
  aoEntrar: (estado: EstadoConta) => void;
  /** "Usar minha chave da Anthropic": abre Preferências no bloco da chave. */
  aoUsarChave: () => void;
}

export interface PainelEntrar {
  el: HTMLElement;
  /** Foco no campo certo do passo de agora. */
  focar(): void;
  destruir(): void;
}

const TAMANHO_CODIGO = 6;

/**
 * Tela "Entrar": e-mail, depois o código de 6 dígitos. Ocupa a aba toda; o cabeçalho e as abas continuam visíveis.
 * Voltar e Trocar e-mail andam um passo sem perder o e-mail digitado.
 */
export function criarPainelEntrar(o: OpcoesPainelEntrar): PainelEntrar {
  let etapa: EtapaEntrar = 'email';
  let email = '';
  let enviando = false;
  let verificando = false;
  /** Relógio (ms) em que o botão do passo volta depois de "Muitas tentativas". 0 = sem bloqueio. */
  let bloqueioAte = 0;
  /** Relógio (ms) em que o reenvio do código fica liberado. */
  let reenvioAte = 0;

  // ================= passo 1: e-mail =================
  const voltar = h('button', { class: 'link ic-esq voltar', type: 'button', onclick: () => o.aoVoltar() }, icone('voltar'), 'Voltar');
  const campoEmail = h('input', {
    class: 'entrada g',
    id: 'entrar-email',
    type: 'email',
    inputmode: 'email',
    autocomplete: 'email',
    spellcheck: 'false',
    placeholder: 'voce@exemplo.com',
    'aria-describedby': 'entrar-email-msg',
  });
  const statusEmail = h('p', { class: 'cmsg', id: 'entrar-email-msg', role: 'status' });
  const erroEmail = h('p', { class: 'cmsg falha', role: 'alert', hidden: true });
  const botaoEmail = h('button', { class: 'btn primario g', type: 'submit', disabled: true }, 'Enviar código');
  const dicaEmail = h('p', { class: 'dica', hidden: true });
  const avisoEl = o.aviso ? h('p', { class: 'cmsg neutro', role: 'status' }, o.aviso) : null;
  const formEmail = h(
    'form',
    { class: 'campo', novalidate: true },
    h('label', { class: 'rotulo', for: 'entrar-email' }, 'E-mail'),
    campoEmail,
    statusEmail,
    erroEmail,
    botaoEmail,
    dicaEmail,
  );
  const usarChave = h('button', { class: 'link', type: 'button', onclick: () => o.aoUsarChave() }, 'Usar minha chave da Anthropic');
  const passoEmail = h(
    'div',
    { class: 'painel' },
    voltar,
    h(
      'div',
      { class: 'corpo' },
      h(
        'div',
        null,
        avisoEl,
        h('h2', { class: 'titulo' }, 'Entre com seu e-mail.'),
        h('p', { class: 'texto' }, 'Você recebe um código de 6 dígitos. Sem senha. Na primeira vez, a conta Grátis é criada na hora.'),
      ),
      formEmail,
      h('p', null, usarChave),
    ),
  );

  // ================= passo 2: código =================
  const trocar = h('button', { class: 'link ic-esq voltar', type: 'button', onclick: () => irParaEmail() }, icone('voltar'), 'Trocar e-mail');
  const emailNoTexto = h('b');
  const campoCodigo = h('input', {
    id: 'entrar-codigo',
    inputmode: 'numeric',
    pattern: '[0-9]*',
    maxlength: String(TAMANHO_CODIGO),
    autocomplete: 'one-time-code',
    'aria-label': 'Código de 6 dígitos',
    'aria-describedby': 'entrar-codigo-msg',
  });
  const casas = Array.from({ length: TAMANHO_CODIGO }, () => h('span', { class: 'casa', 'aria-hidden': 'true' }));
  const grupoCodigo = h('div', { class: 'codigo' }, campoCodigo, h('div', { class: 'casas' }, ...casas));
  const statusCodigo = h('p', { class: 'cmsg', id: 'entrar-codigo-msg', role: 'status' });
  const erroCodigo = h('p', { class: 'cmsg falha', role: 'alert', hidden: true });
  const botaoCodigo = h('button', { class: 'btn primario g', type: 'button', disabled: true, onclick: () => void verificar() }, 'Entrar');
  const botaoReenviar = h('button', { class: 'link', type: 'button', disabled: true, onclick: () => void reenviar() }, rotuloDoReenvio(ESPERA_REENVIO_S));
  const linhaReenvio = h('p', { class: 'dica' }, 'Não chegou? ', botaoReenviar);
  const dicaCodigo = h('p', { class: 'dica', hidden: true });
  const passoCodigo = h(
    'div',
    { class: 'painel', hidden: true },
    trocar,
    h(
      'div',
      { class: 'corpo' },
      h(
        'div',
        null,
        h('h2', { class: 'titulo' }, 'Digite o código.'),
        h('p', { class: 'texto' }, 'Enviamos 6 dígitos para ', emailNoTexto, '. Olhe também o spam.'),
      ),
      h('div', { class: 'campo' }, h('label', { class: 'rotulo', for: 'entrar-codigo' }, 'Código de 6 dígitos'), grupoCodigo, statusCodigo, erroCodigo),
      botaoCodigo,
      linhaReenvio,
      dicaCodigo,
    ),
  );

  const el = h('div', { class: 'entrar' }, passoEmail, passoCodigo);

  // ---------------- helpers ----------------
  const bloqueado = (): boolean => bloqueioAte > Date.now();

  function mostrarErro(p: HTMLElement, texto: string | null): void {
    if (texto) p.replaceChildren(icone('alerta'), texto);
    else p.replaceChildren();
    p.hidden = !texto;
  }

  function desenharEmail(): void {
    const ok = emailValido(campoEmail.value);
    const trava = bloqueado();
    campoEmail.disabled = enviando;
    botaoEmail.disabled = enviando || trava || !ok;
    if (enviando) {
      botaoEmail.setAttribute('aria-busy', 'true');
      botaoEmail.replaceChildren(h('span', { class: 'anel' }), 'Enviando código…');
      statusEmail.replaceChildren(h('span', { class: 'so-leitor' }, 'Enviando o código para o seu e-mail'));
    } else {
      botaoEmail.removeAttribute('aria-busy');
      botaoEmail.replaceChildren('Enviar código');
      statusEmail.replaceChildren();
    }
    const dica = trava && etapa === 'email' ? dicaDoBloqueio(segundosAte(bloqueioAte, Date.now())) : null;
    dicaEmail.textContent = dica ?? '';
    dicaEmail.hidden = !dica;
  }

  function desenharCodigo(): void {
    const digitos = campoCodigo.value;
    const foco = document.activeElement === campoCodigo;
    casas.forEach((c, i) => {
      c.textContent = digitos[i] ?? '';
      c.classList.toggle('ativa', foco && i === Math.min(digitos.length, TAMANHO_CODIGO - 1) && digitos.length < TAMANHO_CODIGO);
    });
    const trava = bloqueado();
    grupoCodigo.classList.toggle('ocupado', verificando);
    campoCodigo.readOnly = verificando;
    botaoCodigo.disabled = verificando || trava || digitos.length < TAMANHO_CODIGO;
    if (verificando) {
      botaoCodigo.setAttribute('aria-busy', 'true');
      botaoCodigo.replaceChildren(h('span', { class: 'anel' }), 'Entrando…');
    } else {
      botaoCodigo.removeAttribute('aria-busy');
      botaoCodigo.replaceChildren('Entrar');
    }
    desenharReenvio();
  }

  function desenharReenvio(): void {
    const trava = bloqueado() && etapa === 'codigo';
    const falta = segundosAte(reenvioAte, Date.now());
    botaoReenviar.textContent = rotuloDoReenvio(falta);
    botaoReenviar.disabled = falta > 0 || verificando || enviando || trava;
    linhaReenvio.hidden = trava;
    dicaCodigo.hidden = !trava;
    if (trava) dicaCodigo.textContent = dicaDoBloqueio(segundosAte(bloqueioAte, Date.now()));
  }

  function limparErroDoCodigo(): void {
    grupoCodigo.classList.remove('errado');
    campoCodigo.removeAttribute('aria-invalid');
    mostrarErro(erroCodigo, null);
    statusCodigo.textContent = '';
  }

  function erroNoCodigo(texto: string, vermelho: boolean): void {
    mostrarErro(erroCodigo, texto);
    if (vermelho) {
      // Tira e põe a classe para a tremida rodar de novo a cada erro.
      grupoCodigo.classList.remove('errado');
      void grupoCodigo.offsetWidth;
      grupoCodigo.classList.add('errado');
      campoCodigo.setAttribute('aria-invalid', 'true');
    }
    campoCodigo.setAttribute('aria-describedby', 'entrar-codigo-msg');
  }

  function limparErroDoEmail(): void {
    campoEmail.removeAttribute('aria-invalid');
    mostrarErro(erroEmail, null);
  }

  function irParaEmail(): void {
    etapa = 'email';
    passoCodigo.hidden = true;
    passoEmail.hidden = false;
    campoCodigo.value = '';
    limparErroDoCodigo();
    verificando = false;
    desenharEmail();
    campoEmail.focus();
  }

  function irParaCodigo(): void {
    etapa = 'codigo';
    passoEmail.hidden = true;
    passoCodigo.hidden = false;
    emailNoTexto.textContent = email;
    campoCodigo.value = '';
    limparErroDoCodigo();
    reenvioAte = Date.now() + ESPERA_REENVIO_S * 1000;
    desenharCodigo();
    campoCodigo.focus();
  }

  // ---------------- ações ----------------
  async function enviarCodigo(): Promise<void> {
    const digitado = campoEmail.value.trim();
    if (enviando || bloqueado()) return;
    if (!emailValido(digitado)) {
      mostrarErro(erroEmail, TEXTO_EMAIL_INVALIDO);
      campoEmail.setAttribute('aria-invalid', 'true');
      return;
    }
    email = digitado;
    limparErroDoEmail();
    enviando = true;
    desenharEmail();
    const r = await api.conta.pedirCodigo(email).catch(() => null);
    enviando = false;
    if (r?.ok) {
      irParaCodigo();
      return;
    }
    const erro = r ? erroDeEntrar(r.erro, 'email') : { tipo: 'servidor' as const, texto: TEXTO_SEM_SERVIDOR };
    mostrarErro(erroEmail, erro.texto);
    if (erro.tipo === 'email' || erro.tipo === 'bloqueio') campoEmail.setAttribute('aria-invalid', 'true');
    if (erro.tipo === 'bloqueio') bloqueioAte = Date.now() + (erro.esperarSegundos ?? 60) * 1000;
    desenharEmail();
    if (!bloqueado()) campoEmail.focus();
  }

  async function verificar(): Promise<void> {
    const codigo = campoCodigo.value;
    if (verificando || bloqueado() || codigo.length < TAMANHO_CODIGO) return;
    limparErroDoCodigo();
    verificando = true;
    desenharCodigo();
    const r = await api.conta.entrar(email, codigo).catch(() => null);
    verificando = false;
    if (r?.ok) {
      o.aoEntrar(r.estado);
      return;
    }
    const erro = r ? erroDeEntrar(r.erro, 'codigo') : { tipo: 'servidor' as const, texto: TEXTO_SEM_SERVIDOR };
    if (erro.tipo === 'bloqueio') bloqueioAte = Date.now() + (erro.esperarSegundos ?? 60) * 1000;
    if (erro.tipo === 'codigo') campoCodigo.value = '';
    erroNoCodigo(erro.texto, erro.tipo === 'codigo');
    desenharCodigo();
    campoCodigo.focus();
  }

  async function reenviar(): Promise<void> {
    if (enviando || verificando || bloqueado() || segundosAte(reenvioAte, Date.now()) > 0) return;
    enviando = true;
    desenharCodigo();
    const r = await api.conta.pedirCodigo(email).catch(() => null);
    enviando = false;
    campoCodigo.value = '';
    limparErroDoCodigo();
    if (r?.ok) {
      reenvioAte = Date.now() + ESPERA_REENVIO_S * 1000;
      statusCodigo.textContent = 'Enviamos um código novo.';
    } else {
      const erro = r ? erroDeEntrar(r.erro, 'email') : { tipo: 'servidor' as const, texto: TEXTO_SEM_SERVIDOR };
      if (erro.tipo === 'bloqueio') bloqueioAte = Date.now() + (erro.esperarSegundos ?? 60) * 1000;
      erroNoCodigo(erro.tipo === 'email' ? TEXTO_SEM_SERVIDOR : erro.texto, false);
    }
    desenharCodigo();
    campoCodigo.focus();
  }

  // ---------------- eventos ----------------
  formEmail.addEventListener('submit', (e) => {
    e.preventDefault();
    void enviarCodigo();
  });
  campoEmail.addEventListener('input', () => {
    // Apagar ou corrigir o e-mail tira o erro vermelho: só volta ao sair do campo de novo.
    if (!bloqueado()) limparErroDoEmail();
    desenharEmail();
  });
  campoEmail.addEventListener('blur', () => {
    const t = campoEmail.value.trim();
    if (!t || emailValido(t) || enviando) return;
    mostrarErro(erroEmail, TEXTO_EMAIL_INVALIDO);
    campoEmail.setAttribute('aria-invalid', 'true');
  });
  campoEmail.addEventListener('keydown', (e) => {
    // Enter com e-mail torto: o botão está travado, então a tela explica o porquê.
    if (e.key === 'Enter' && campoEmail.value.trim() && !emailValido(campoEmail.value)) {
      mostrarErro(erroEmail, TEXTO_EMAIL_INVALIDO);
      campoEmail.setAttribute('aria-invalid', 'true');
    }
  });

  campoCodigo.addEventListener('input', () => {
    const antes = campoCodigo.value;
    const limpo = soDigitosDoCodigo(antes);
    if (limpo !== antes) campoCodigo.value = limpo;
    if (limpo.length > 0) limparErroDoCodigo();
    desenharCodigo();
    if (limpo.length === TAMANHO_CODIGO) void verificar();
  });
  campoCodigo.addEventListener('paste', (e) => {
    // Colar "123 456" ou "123-456": o maxlength cortaria antes de limpar, então a limpeza vem primeiro.
    const texto = e.clipboardData?.getData('text') ?? '';
    e.preventDefault();
    campoCodigo.value = soDigitosDoCodigo(texto);
    campoCodigo.dispatchEvent(new Event('input'));
  });
  campoCodigo.addEventListener('focus', desenharCodigo);
  campoCodigo.addEventListener('blur', desenharCodigo);

  // Um relógio só: contagem do reenvio e do bloqueio.
  const relogio = window.setInterval(() => {
    if (bloqueioAte && !bloqueado()) {
      bloqueioAte = 0;
      // Passou a espera: o erro e o vermelho do campo saem junto com a trava.
      if (etapa === 'email') limparErroDoEmail();
      else limparErroDoCodigo();
    }
    if (etapa === 'email') desenharEmail();
    else desenharCodigo();
  }, 1000);

  desenharEmail();

  return {
    el,
    focar: () => (etapa === 'email' ? campoEmail : campoCodigo).focus(),
    destruir: () => window.clearInterval(relogio),
  };
}
