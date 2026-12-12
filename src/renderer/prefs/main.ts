import '../comum/base.css';
import './prefs.css';
import '../comum/conta.css';
import {
  PAUSA_TODAS_MAX,
  PAUSA_TODAS_MIN,
  VELOCIDADE_MAX,
  VELOCIDADE_MIN,
  VELOCIDADE_PADRAO,
  VOZES_KOKORO,
  textoPausa,
  textoVelocidade,
} from '../../shared/vozes';
import { aceleradorDoTeclado, rotuloDoAtalho, textoDoEstadoAtalho } from '../../shared/atalho';
import { TEXTO_BLOCO_CHAVE, TEXTO_BLOCO_CHAVE_DICA } from '../../shared/conta-textos';
import { rotuloMotor } from '../../shared/rotulos';
import type { CampoSegredo, ConfigPublica, OrigemChave, PreferenciaVoz, SecaoPrefs } from '../../shared/tipos';
import { api } from '../comum/api';
import { conta } from '../comum/conta-store';
import { h } from '../comum/dom';
import { icone } from '../comum/icones';
import { criarAreaConta } from './area-conta';

type Atualizador = (c: ConfigPublica) => void;
const atualizadores: Atualizador[] = [];

const OPCOES_VOZ: ReadonlyArray<{ valor: PreferenciaVoz; rotulo: string }> = [
  { valor: 'auto', rotulo: 'Automática (a melhor voz disponível)' },
  { valor: 'kokoro', rotulo: 'Voz natural (baixada no computador)' },
  { valor: 'fish', rotulo: 'Voz online (precisa de chave e voz)' },
  { valor: 'sistema', rotulo: 'Voz do sistema' },
];

function secao(titulo: string, ...filhos: Array<Node | null>): HTMLElement {
  return h('section', { class: 'bloco' }, h('h2', null, titulo), ...filhos);
}

function linhaCampo(rotulo: string, controle: HTMLElement, dica?: string, idDica?: string): HTMLElement {
  return h(
    'div',
    { class: 'campo' },
    h('label', { class: 'rotulo', for: controle.id }, rotulo),
    controle,
    dica ? h('p', { class: 'dica', id: idDica }, dica) : null,
  );
}

/** Campo de segredo (chave): mostra só "configurada" ou "não configurada", nunca o valor. */
function campoSegredo(opcoes: {
  campo: CampoSegredo;
  rotulo: string;
  placeholder: string;
  estado: (c: ConfigPublica) => boolean;
  dica?: string;
  /** Diz de onde vem o valor que está valendo. Se vier da variável de ambiente, não há o que remover aqui. */
  origem: (c: ConfigPublica) => OrigemChave;
  /** Aviso extra quando o valor vem da variável de ambiente. */
  avisoDoAmbiente?: string;
}): HTMLElement {
  const id = `seg-${opcoes.campo}`;
  const entrada = h('input', {
    id,
    class: 'entrada',
    type: 'password',
    autocomplete: 'off',
    spellcheck: 'false',
    placeholder: opcoes.placeholder,
    'aria-describedby': `${id}-msg`,
  });
  const selo = h('span', { class: 'selo' });
  const msg = h('p', { class: 'msg', id: `${id}-msg`, role: 'status' });
  const salvar = h('button', { class: 'btn primario', type: 'button' }, 'Salvar');
  const remover = h('button', { class: 'btn', type: 'button' }, 'Remover');
  const nota = h('p', { class: 'dica' });

  let cripto = true;
  const habilitar = () => {
    entrada.disabled = !cripto;
    salvar.disabled = !cripto;
  };

  async function aoSalvar(): Promise<void> {
    const valor = entrada.value;
    if (!valor.trim()) {
      msg.className = 'msg erro';
      msg.textContent = 'Cole a chave no campo antes de salvar.';
      return;
    }
    salvar.disabled = true;
    const r = await api.config.salvarSegredo(opcoes.campo, valor);
    // O valor sai do campo na hora, tenha dado certo ou não.
    entrada.value = '';
    habilitar();
    msg.className = r.ok ? 'msg ok' : 'msg erro';
    msg.textContent = r.ok ? 'Salva com segurança neste computador.' : (r.mensagem ?? 'Não consegui salvar.');
  }
  salvar.addEventListener('click', () => void aoSalvar());
  entrada.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') void aoSalvar();
  });
  remover.addEventListener('click', async () => {
    await api.config.removerSegredo(opcoes.campo);
    msg.className = 'msg ok';
    msg.textContent = 'Removida.';
  });

  atualizadores.push((c) => {
    const ok = opcoes.estado(c);
    cripto = c.criptoDisponivel;
    const doAmbiente = ok && opcoes.origem(c) === 'ambiente';
    selo.textContent = doAmbiente ? 'configurada pela variável de ambiente' : ok ? 'configurada' : 'não configurada';
    selo.className = ok ? 'selo ligado' : 'selo';
    // Remover só apaga o que foi salvo aqui; um valor que vem do ambiente não some por este botão.
    remover.hidden = !ok || doAmbiente;
    nota.textContent = doAmbiente ? (opcoes.avisoDoAmbiente ?? '') : '';
    nota.hidden = !doAmbiente || !opcoes.avisoDoAmbiente;
    habilitar();
  });

  return h(
    'div',
    { class: 'campo' },
    h('div', { class: 'cab-campo' }, h('label', { class: 'rotulo', for: id }, opcoes.rotulo), selo),
    h('div', { class: 'linha' }, entrada, salvar, remover),
    nota,
    opcoes.dica ? h('p', { class: 'dica' }, opcoes.dica) : null,
    msg,
  );
}

/** Monta a página. Devolve o que leva a pessoa a uma seção (quando o chat manda abrir direto na chave). */
function montar(raiz: HTMLElement): (secao: SecaoPrefs) => void {
  // ---- aviso quando não há cofre de senhas (Linux sem keyring) ----
  const semCofre = h(
    'div',
    { class: 'aviso-cofre', role: 'alert', hidden: true },
    icone('alerta'),
    h(
      'div',
      null,
      h('b', null, 'Este computador não tem um cofre de senhas.'),
      h(
        'p',
        null,
        'Por segurança o app não guarda chaves em texto puro. Defina a variável de ambiente ANTHROPIC_API_KEY (e as da voz online, se quiser; estão no README) e abra o app de novo. No Linux, instalar o GNOME Keyring ou o KWallet também resolve.',
      ),
    ),
  );
  atualizadores.push((c) => {
    semCofre.hidden = c.criptoDisponivel;
  });

  const areaConta = criarAreaConta();

  // ---- Claude ----
  const modelo = h('input', {
    id: 'modelo',
    class: 'entrada',
    type: 'text',
    autocomplete: 'off',
    spellcheck: 'false',
    maxlength: 100,
  });
  const modeloMsg = h('p', { class: 'dica' });
  const salvarModelo = async () => {
    await api.config.salvar({ modelo: modelo.value.trim() });
  };
  modelo.addEventListener('change', () => void salvarModelo());
  modelo.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') void salvarModelo();
  });
  atualizadores.push((c) => {
    modelo.placeholder = c.modeloPadrao;
    if (document.activeElement !== modelo) modelo.value = c.modelo;
    modelo.disabled = c.modeloPorAmbiente;
    modeloMsg.textContent = c.modeloPorAmbiente
      ? 'O modelo está definido pela variável de ambiente AI_MODEL.'
      : `Deixe vazio para usar o padrão (${c.modeloPadrao}).`;
  });

  const blocoClaude = secao(
    TEXTO_BLOCO_CHAVE,
    campoSegredo({
      campo: 'claude',
      rotulo: 'Chave da API do Claude',
      placeholder: 'Cole a chave aqui',
      estado: (c) => c.chaveClaude === 'configurada',
      dica: TEXTO_BLOCO_CHAVE_DICA,
      origem: (c) => c.chaveClaudeOrigem,
      avisoDoAmbiente: 'A variável ANTHROPIC_API_KEY tem prioridade sobre uma chave salva aqui. Para usar a das Preferências, tire a variável do ambiente e reabra o app.',
    }),
    linhaCampo('Modelo', modelo),
    modeloMsg,
  );

  // ---- Voz ----
  const voz = h(
    'select',
    { id: 'voz', class: 'entrada' },
    ...OPCOES_VOZ.map((o) => h('option', { value: o.valor }, o.rotulo)),
  );
  voz.addEventListener('change', () => void api.config.salvar({ voz: voz.value as PreferenciaVoz }));

  const vozKokoro = h(
    'select',
    { id: 'voz-kokoro', class: 'entrada' },
    ...VOZES_KOKORO.map((v) => h('option', { value: v.id }, v.rotulo)),
  );
  vozKokoro.addEventListener('change', () => void api.config.salvar({ vozKokoro: vozKokoro.value }));

  const velocidade = h('input', {
    id: 'velocidade',
    class: 'faixa',
    type: 'range',
    min: VELOCIDADE_MIN,
    max: VELOCIDADE_MAX,
    step: 0.05,
    value: VELOCIDADE_PADRAO,
  });
  const velocidadeValor = h('output', { class: 'valor', for: 'velocidade' }, textoVelocidade(VELOCIDADE_PADRAO));
  velocidade.addEventListener('input', () => {
    velocidadeValor.textContent = textoVelocidade(Number(velocidade.value));
  });
  velocidade.addEventListener('change', () => void api.config.salvar({ velocidade: Number(velocidade.value) }));

  const pausa = h('input', {
    id: 'pausa-todas',
    class: 'faixa',
    type: 'range',
    min: PAUSA_TODAS_MIN,
    max: PAUSA_TODAS_MAX,
    step: 0.25,
    value: 0.25,
  });
  const pausaValor = h('output', { class: 'valor', for: 'pausa-todas' }, textoPausa(0.25));
  pausa.addEventListener('input', () => {
    pausaValor.textContent = textoPausa(Number(pausa.value));
  });
  pausa.addEventListener('change', () => void api.config.salvar({ pausaTodas: Number(pausa.value) }));

  const ultimoMotor = h('p', { class: 'dica' });
  atualizadores.push((c) => {
    voz.value = c.voz;
    vozKokoro.value = c.vozKokoro;
    if (document.activeElement !== velocidade) velocidade.value = String(c.velocidade);
    velocidadeValor.textContent = textoVelocidade(c.velocidade);
    if (document.activeElement !== pausa) pausa.value = String(c.pausaTodas);
    pausaValor.textContent = textoPausa(c.pausaTodas);
    const nome = rotuloMotor(c.ultimoMotorVoz);
    ultimoMotor.textContent = nome ? `Última voz usada: ${nome}.` : 'Nenhuma fala ainda nesta sessão.';
  });

  const blocoVoz = secao(
    'Voz em inglês',
    linhaCampo('Voz', voz),
    linhaCampo('Tipo de voz natural', vozKokoro, 'Na primeira vez o app baixa a voz (cerca de 90 MB) e depois funciona sem internet.'),
    h(
      'div',
      { class: 'campo' },
      h('div', { class: 'cab-campo' }, h('label', { class: 'rotulo', for: 'velocidade' }, 'Velocidade'), velocidadeValor),
      velocidade,
      h('p', { class: 'dica' }, 'Também fica no botão pequeno do chat e de Palavras. A voz natural já gera o áudio nessa velocidade.'),
    ),
    h(
      'div',
      { class: 'campo' },
      h('div', { class: 'cab-campo' }, h('label', { class: 'rotulo', for: 'pausa-todas' }, 'Pausa no "Ouvir todas"'), pausaValor),
      pausa,
      h('p', { class: 'dica' }, 'Tempo de silêncio entre uma palavra e a próxima.'),
    ),
    ultimoMotor,
  );

  // ---- Atalho global ----
  const atalho = h('input', {
    id: 'atalho',
    class: 'entrada',
    type: 'text',
    autocomplete: 'off',
    spellcheck: 'false',
    maxlength: 40,
    'aria-describedby': 'atalho-msg',
  });
  const atalhoMsg = h('p', { class: 'msg', id: 'atalho-msg', role: 'status' });
  const restaurar = h('button', { class: 'btn', type: 'button' }, 'Restaurar padrão');
  let configAtual: ConfigPublica | null = null;
  const mostrarAtalho = (c: ConfigPublica) => {
    if (document.activeElement !== atalho) atalho.value = rotuloDoAtalho(c.atalho, c.plataforma);
    const e = textoDoEstadoAtalho(c.atalhoEstado, rotuloDoAtalho(c.atalho, c.plataforma));
    atalhoMsg.className = `msg ${e.tom}`;
    atalhoMsg.textContent = e.texto;
    restaurar.hidden = c.atalho === c.atalhoPadrao;
  };
  // Enter dispara a tecla e também o "change" do campo, e sair do campo pode disparar outro "change":
  // os pedidos entram numa fila para serem atendidos um de cada vez, na ordem em que a pessoa fez.
  let fila: Promise<void> = Promise.resolve();
  function definirAtalho(texto: string): Promise<void> {
    fila = fila.then(() => aplicarAtalho(texto));
    return fila;
  }
  async function aplicarAtalho(texto: string): Promise<void> {
    const r = await api.atalho.definir(texto);
    if (r.ok) {
      // O aviso de "ativo" chega pela configuração; aqui só deixa o campo na forma de leitura (⌥⌘E).
      if (configAtual) atalho.value = rotuloDoAtalho(r.acelerador, configAtual.plataforma);
      return;
    }
    atalhoMsg.className = 'msg erro';
    atalhoMsg.textContent = r.mensagem;
    // A combinação que vale continua a anterior: o campo volta a mostrá-la.
    if (configAtual) atalho.value = rotuloDoAtalho(configAtual.atalho, configAtual.plataforma);
  }
  atalho.addEventListener('change', () => void definirAtalho(atalho.value));
  atalho.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      void definirAtalho(atalho.value);
      return;
    }
    // Apertar a combinação no campo grava na hora (Ctrl+C, Cmd+V e digitação comum seguem normais).
    const combo = aceleradorDoTeclado({ ctrl: e.ctrlKey, alt: e.altKey, shift: e.shiftKey, meta: e.metaKey, code: e.code });
    if (combo === null) return;
    e.preventDefault();
    atalho.value = combo;
    void definirAtalho(combo);
  });
  restaurar.addEventListener('click', () => {
    if (configAtual) void definirAtalho(configAtual.atalhoPadrao);
  });
  atualizadores.push((c) => {
    configAtual = c;
    mostrarAtalho(c);
  });

  const blocoAtalho = secao(
    'Atalho global',
    h(
      'div',
      { class: 'campo' },
      h('label', { class: 'rotulo', for: 'atalho' }, 'Abrir o chat e explicar o texto copiado'),
      h('div', { class: 'linha' }, atalho, restaurar),
      atalhoMsg,
      h(
        'p',
        { class: 'dica' },
        'Copie um texto em qualquer app e use o atalho: o chat abre e explica o que você copiou (sem texto copiado, só abre). Aperte a combinação no campo ou digite, por exemplo, Ctrl+Alt+E.',
      ),
    ),
  );

  // ---- Voz online (opcional) ----
  const blocoFish = secao(
    'Voz online (opcional)',
    h('p', { class: 'dica' }, 'Só é usada se você informar a chave e o identificador da voz. Sem isso, o app usa a voz natural.'),
    campoSegredo({
      campo: 'fishChave',
      rotulo: 'Chave da voz online',
      placeholder: 'Cole a chave aqui',
      estado: (c) => c.fishChave === 'configurada',
      origem: (c) => c.fishChaveOrigem,
      avisoDoAmbiente: 'A variável de ambiente da chave da voz online tem prioridade sobre uma chave salva aqui.',
    }),
    campoSegredo({
      campo: 'fishVoiceId',
      rotulo: 'Identificador da voz online',
      placeholder: 'Cole o identificador aqui',
      estado: (c) => c.fishVoiceId === 'configurado',
      origem: (c) => c.fishVoiceIdOrigem,
      avisoDoAmbiente: 'A variável de ambiente do identificador da voz tem prioridade sobre um identificador salvo aqui.',
    }),
  );

  // ---- Aparência ----
  const solido = h('input', { id: 'solido', type: 'checkbox' });
  solido.addEventListener('change', () => void api.config.salvar({ fundoSolido: solido.checked }));
  atualizadores.push((c) => {
    solido.checked = c.fundoSolido;
  });
  const blocoAparencia = secao(
    'Aparência',
    h(
      'label',
      { class: 'marca', for: 'solido' },
      solido,
      h('span', null, 'Fundo sólido (sem translucidez)'),
    ),
    h('p', { class: 'dica' }, 'Use se o fundo transparente ficar estranho ou difícil de ler no seu computador.'),
  );

  // ---- Palavras ----
  const auto = h('input', { id: 'palavras-auto', type: 'checkbox' });
  auto.addEventListener('change', () => void api.config.salvar({ palavrasAuto: auto.checked }));
  atualizadores.push((c) => {
    auto.checked = c.palavrasAuto;
  });
  const blocoPalavras = secao(
    'Palavras',
    h('label', { class: 'marca', for: 'palavras-auto' }, auto, h('span', null, 'Salvar automaticamente os trechos explicados')),
    h('p', { class: 'dica' }, 'Os trechos explicados no Chat e na Conversa entram na aba Palavras sozinhos. Desligado, você guarda um a um pelo marcador.'),
  );

  raiz.append(
    h('header', { class: 'topo' }, h('h1', null, 'Preferências')),
    semCofre,
    areaConta.el,
    blocoClaude,
    blocoVoz,
    blocoAtalho,
    blocoFish,
    blocoPalavras,
    blocoAparencia,
  );

  return (qual) => {
    if (qual !== 'chave') return;
    blocoClaude.scrollIntoView({ block: 'start' });
    document.getElementById('seg-claude')?.focus();
  };
}

async function iniciar(): Promise<void> {
  const raiz = document.getElementById('app');
  if (!raiz) return;
  void conta.iniciar().catch(() => undefined);
  const irParaSecao = montar(raiz);
  const aplicar = (c: ConfigPublica) => {
    document.documentElement.dataset.plataforma = c.plataforma;
    for (const a of atualizadores) a(c);
  };
  api.config.aoMudar(aplicar);
  aplicar(await api.config.obter());
  api.estado.aoIrParaSecaoPrefs(irParaSecao);
  const pedida = await api.estado.secaoPrefsPendente();
  if (pedida) irParaSecao(pedida);
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') window.close();
  });
}

void iniciar();
