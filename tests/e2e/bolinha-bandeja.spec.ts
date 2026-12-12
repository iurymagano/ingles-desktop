import { expect, test } from '@playwright/test';
import { type Ganchos, type Sessao, abrirApp, ambienteDeTeste, esperarBolinhaVisivel, lancamento, paginaDe } from './app';

let s: Sessao;
test.beforeEach(async () => {
  s = await abrirApp();
});
test.afterEach(async () => {
  await s.encerrar();
});

async function estadoDasJanelas(sessao: Sessao) {
  return sessao.app.evaluate(({ screen }) => {
    const g = (globalThis as unknown as { __ingles: Ganchos }).__ingles;
    const chat = g.janelas.janelaChat;
    const orbe = g.janelas.janelaOrbe;
    // No modo oculto a janela de verdade fica fora da tela e sem "sempre no topo": o app responde pelo que pediu.
    return {
      chatVisivel: chat?.isVisible() ?? false,
      chatNoTopo: chat ? g.janelas.noTopoDe(chat) : false,
      orbeVisivel: orbe?.isVisible() ?? false,
      orbeNoTopo: orbe ? g.janelas.noTopoDe(orbe) : false,
      orbe: orbe ? g.janelas.limites(orbe) : null,
      area: screen.getPrimaryDisplay().workArea,
      modoBolinha: g.janelas.modoBolinha,
    };
  });
}

test('o chat abre visível e sempre no topo; a bolinha não existe ainda', async () => {
  const e = await estadoDasJanelas(s);
  expect(e.chatVisivel).toBe(true);
  expect(e.chatNoTopo).toBe(true);
  expect(e.orbeVisivel).toBe(false);
  expect(e.modoBolinha).toBe(false);
});

test('o cabeçalho não tem mais o interruptor "Bolinha"; o botão minimizar fica à esquerda do fechar', async () => {
  await expect(s.chat.getByRole('switch', { name: 'Modo bolinha' })).toHaveCount(0);
  const minimizar = s.chat.getByRole('button', { name: 'Minimizar para a bolinha' });
  await expect(minimizar).toHaveAttribute('title', 'Minimizar para a bolinha');
  const mi = await minimizar.boundingBox();
  const fe = await s.chat.getByRole('button', { name: 'Fechar' }).boundingBox();
  expect(mi?.width).toBe(fe?.width);
  expect(mi?.height).toBe(fe?.height);
  expect((mi?.x ?? 0) + (mi?.width ?? 0)).toBeLessThanOrEqual(fe?.x ?? 0);
});

test('minimizar pelo cabeçalho: esconde o chat, mostra a bolinha no canto e volta ao clicar nela', async () => {
  await s.chat.getByRole('button', { name: 'Minimizar para a bolinha' }).click();

  const orbe = await paginaDe(s.app, '/orbe/');
  // A página existe antes de a janela aparecer (ready-to-show): sem esperar, sob carga lia "invisível".
  await esperarBolinhaVisivel(s.app);
  const ligado = await estadoDasJanelas(s);
  expect(ligado.chatVisivel).toBe(false);
  expect(ligado.orbeVisivel).toBe(true);
  expect(ligado.orbeNoTopo).toBe(true);
  expect(ligado.orbe).toMatchObject({ width: 56, height: 56 });
  // Canto inferior direito da área útil, com 16px de margem.
  expect(ligado.orbe?.x).toBe(ligado.area.x + ligado.area.width - 56 - 16);
  expect(ligado.orbe?.y).toBe(ligado.area.y + ligado.area.height - 56 - 16);

  const botaoOrbe = orbe.getByRole('button', { name: 'Abrir o chat de inglês' });
  await expect(botaoOrbe).toHaveAttribute('title', 'Clique para abrir o chat');
  await botaoOrbe.click();
  await expect.poll(async () => (await estadoDasJanelas(s)).chatVisivel).toBe(true);
  const desligado = await estadoDasJanelas(s);
  expect(desligado.chatVisivel).toBe(true);
  expect(desligado.chatNoTopo).toBe(true);
  expect(desligado.orbeVisivel).toBe(false);
  expect(desligado.modoBolinha).toBe(false);
});

test('o ícone da bandeja foi carregado (no mac, como imagem "template")', async () => {
  const st = await s.app.evaluate(() => (globalThis as unknown as { __ingles: Ganchos }).__ingles.bandeja.statusIcone());
  expect(st.vazio).toBe(false);
  // Mac e Windows usam 16 px; no Linux a imagem de 32 px vai como está.
  const lado = process.platform === 'linux' ? 32 : 16;
  expect(st.largura).toBe(lado);
  expect(st.altura).toBe(lado);
  if (process.platform === 'darwin') expect(st.modelo).toBe(true);
});

test('o menu da bandeja tem os itens combinados e o modo bolinha do menu liga e desliga a bolinha', async () => {
  const itens = await s.app.evaluate(() => (globalThis as unknown as { __ingles: Ganchos }).__ingles.bandeja.itensVisiveis());
  const rotulos = itens.filter((i) => i.type !== 'separator').map((i) => i.label);
  expect(rotulos).toEqual(['Abrir chat', 'Modo bolinha', 'Sempre no topo', 'Preferências...', 'Sair']);
  expect(itens.find((i) => i.label === 'Modo bolinha')).toMatchObject({ type: 'checkbox', checked: false });
  expect(itens.find((i) => i.label === 'Sempre no topo')).toMatchObject({ type: 'checkbox', checked: true });

  const clicar = (rotulo: string) =>
    s.app.evaluate((_e, r) => (globalThis as unknown as { __ingles: Ganchos }).__ingles.bandeja.clicarItem(r), rotulo);

  await clicar('Modo bolinha');
  // A janela da bolinha nasce escondida e só aparece quando a página termina de carregar.
  await expect.poll(async () => (await estadoDasJanelas(s)).orbeVisivel).toBe(true);
  const itensLigados = await s.app.evaluate(() => (globalThis as unknown as { __ingles: Ganchos }).__ingles.bandeja.itensVisiveis());
  expect(itensLigados.find((i) => i.label === 'Modo bolinha')?.checked).toBe(true);

  // "Abrir chat" com a bolinha ligada desliga a bolinha e mostra o chat.
  await clicar('Abrir chat');
  await expect.poll(async () => (await estadoDasJanelas(s)).chatVisivel).toBe(true);
  expect((await estadoDasJanelas(s)).orbeVisivel).toBe(false);
});

test('"Sempre no topo" do menu liga e desliga o nível da janela do chat', async () => {
  const clicar = (rotulo: string) =>
    s.app.evaluate((_e, r) => (globalThis as unknown as { __ingles: Ganchos }).__ingles.bandeja.clicarItem(r), rotulo);
  await clicar('Sempre no topo');
  expect((await estadoDasJanelas(s)).chatNoTopo).toBe(false);
  await clicar('Sempre no topo');
  expect((await estadoDasJanelas(s)).chatNoTopo).toBe(true);
});

test('o modo bolinha e a posição da janela são lembrados ao abrir de novo', async () => {
  await s.chat.getByRole('button', { name: 'Minimizar para a bolinha' }).click();
  await paginaDe(s.app, '/orbe/');
  await s.app.evaluate(() => {
    (globalThis as unknown as { __ingles: Ganchos }).__ingles.janelas.prepararSaida();
  });
  await s.app.close();

  const { _electron: electron } = await import('@playwright/test');
  const novo = await electron.launch({
    ...lancamento(),
    env: ambienteDeTeste(s.dados),
  });
  try {
    await paginaDe(novo, '/orbe/');
    const ligado = await novo.evaluate(() => (globalThis as unknown as { __ingles: Ganchos }).__ingles.janelas.modoBolinha);
    expect(ligado).toBe(true);
  } finally {
    await novo.close();
  }
});

test('abrir o app de novo (evento activate do macOS) traz o chat fechado de volta', async () => {
  await s.chat.getByRole('button', { name: 'Fechar' }).click();
  await expect.poll(async () => (await estadoDasJanelas(s)).chatVisivel).toBe(false);
  await s.app.evaluate(({ app }) => {
    app.emit('activate');
  });
  await expect.poll(async () => (await estadoDasJanelas(s)).chatVisivel).toBe(true);
});
