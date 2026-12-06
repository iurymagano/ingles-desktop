import { expect, test } from '@playwright/test';
import { type Sessao, abrirApp, lerJsonDe } from './app';

let s: Sessao;
test.beforeEach(async () => {
  s = await abrirApp();
});
test.afterEach(async () => {
  await s.encerrar();
});

test('o chat é uma janela sempre no topo, sem moldura e com os textos em português', async () => {
  const info = await s.app.evaluate(() => {
    const j = (globalThis as unknown as { __ingles: { janelas: { janelaChat: Electron.BrowserWindow } } }).__ingles.janelas.janelaChat;
    const b = j.getBounds();
    return { noTopo: j.isAlwaysOnTop(), largura: b.width, altura: b.height };
  });
  expect(info.noTopo).toBe(true);
  expect(info.largura).toBe(400);
  expect(info.altura).toBe(640);
  await expect(s.chat.getByRole('heading', { name: /Escreva uma frase/ })).toBeVisible();
  await expect(s.chat.getByRole('button', { name: /Nice to meet you/ })).toBeVisible();
  await expect(s.chat.getByRole('button', { name: /Como eu peço a conta no restaurante\?/ })).toBeVisible();
  await expect(s.chat.getByRole('button', { name: /I'm looking forward to it/ })).toBeVisible();
});

test('o painel ocupa a janela inteira e o campo de texto fica no rodapé', async () => {
  const janela = await s.chat.locator('.janela').boundingBox();
  const campo = await s.chat.getByLabel('Frase para traduzir e explicar').boundingBox();
  const conteudo = await s.app.evaluate(() => {
    const j = (globalThis as unknown as { __ingles: { janelas: { janelaChat: Electron.BrowserWindow } } }).__ingles.janelas.janelaChat;
    return j.getContentBounds();
  });
  expect(janela?.height).toBeCloseTo(conteudo.height, 0);
  expect(janela?.width).toBeCloseTo(conteudo.width, 0);
  // O campo termina a menos de 40 px do fim da janela (e não colado logo abaixo da lista, no meio).
  expect((campo?.y ?? 0) + (campo?.height ?? 0)).toBeGreaterThan(conteudo.height - 40);
});

test('envia uma frase e mostra frase em inglês, tradução, trechos e exemplos', async () => {
  const caixa = s.chat.getByLabel('Frase para traduzir e explicar');
  await caixa.fill("If someone says 'I am great!', how do you respond?");
  await caixa.press('Enter');

  await expect(s.chat.locator('.me')).toHaveText("If someone says 'I am great!', how do you respond?");
  await expect(s.chat.locator('.phrase b')).toHaveText("If someone says 'I am great!', how do you respond?");
  await expect(s.chat.locator('.tr')).toContainText('Se alguém diz');
  await expect(s.chat.locator('.sec', { hasText: 'Por trechos' })).toBeVisible();
  await expect(s.chat.locator('.part')).toHaveCount(4);
  await expect(s.chat.getByText('= Alguém')).toBeVisible();
  await expect(s.chat.locator('.sec', { hasText: 'Exemplos' })).toBeVisible();
  await expect(s.chat.locator('.ex')).toHaveCount(2);
  await expect(s.chat.getByText('Glad to hear it! What happened?')).toBeVisible();
  await expect(s.chat.getByRole('button', { name: 'Ouvir a frase inteira' })).toBeVisible();
  // O estado vazio some depois da primeira pergunta.
  await expect(s.chat.getByRole('heading', { name: /Escreva uma frase/ })).toBeHidden();
});

test('uma frase em português devolve a versão natural em inglês', async () => {
  await s.chat.getByRole('button', { name: /Como eu peço a conta/ }).click();
  await expect(s.chat.locator('.phrase b')).toHaveText('Could I have the check, please?');
  await expect(s.chat.locator('.tr')).toHaveText('Posso pedir a conta, por favor?');
});

test('Shift+Enter quebra a linha em vez de enviar', async () => {
  const caixa = s.chat.getByLabel('Frase para traduzir e explicar');
  await caixa.fill('nice');
  await caixa.press('Shift+Enter');
  await caixa.type('to meet you');
  await expect(caixa).toHaveValue('nice\nto meet you');
  await expect(s.chat.locator('.me')).toHaveCount(0);
});

test('salva um trecho, vê em Palavras, o marcador acende e remove', async () => {
  await s.chat.getByRole('button', { name: /Nice to meet you/ }).click();
  await expect(s.chat.locator('.part')).toHaveCount(2);

  const marcador = s.chat.getByRole('button', { name: 'Salvar nas palavras: to meet you', exact: true });
  await expect(marcador).toHaveAttribute('aria-pressed', 'false');
  await marcador.click();
  await expect(s.chat.getByRole('button', { name: 'Tirar das palavras salvas: to meet you', exact: true })).toHaveAttribute('aria-pressed', 'true');

  await s.chat.getByRole('tab', { name: 'Palavras' }).click();
  await expect(s.chat.getByRole('status').filter({ hasText: '1 palavra' })).toBeVisible();
  const linha = s.chat.locator('.w');
  await expect(linha).toHaveCount(1);
  await expect(linha.locator('b')).toHaveText('to meet you');
  await expect(linha.locator('em')).toHaveText('= em conhecer você');
  await expect(linha.locator('.fonte-frase')).toHaveText('Nice to meet you.');

  // Gravou em disco, no arquivo do app.
  const arquivo = lerJsonDe(s.dados, 'palavras.json') as { itens: Array<{ termo: string; criadoEm: string }> };
  expect(arquivo.itens).toHaveLength(1);
  expect(arquivo.itens[0]?.termo).toBe('to meet you');
  expect(Number.isNaN(Date.parse(arquivo.itens[0]?.criadoEm ?? ''))).toBe(false);

  await linha.hover();
  await s.chat.getByRole('button', { name: 'Remover: to meet you' }).click();
  await expect(s.chat.locator('.w')).toHaveCount(0);
  await expect(s.chat.getByRole('heading', { name: 'As palavras que você salvar aparecem aqui' })).toBeVisible();
  expect((lerJsonDe(s.dados, 'palavras.json') as { itens: unknown[] }).itens).toHaveLength(0);

  // De volta ao Chat, o marcador voltou a ficar apagado.
  await s.chat.getByRole('tab', { name: 'Chat' }).click();
  await expect(s.chat.getByRole('button', { name: 'Salvar nas palavras: to meet you', exact: true })).toHaveAttribute('aria-pressed', 'false');
});

test('não duplica: a mesma palavra em outra resposta já aparece salva', async () => {
  await s.chat.getByRole('button', { name: /Nice to meet you/ }).click();
  await s.chat.getByRole('button', { name: 'Salvar nas palavras: to meet you', exact: true }).click();
  await expect(s.chat.getByRole('button', { name: 'Tirar das palavras salvas: to meet you', exact: true })).toBeVisible();

  const caixa = s.chat.getByLabel('Frase para traduzir e explicar');
  await caixa.fill('nice to meet you');
  await caixa.press('Enter');
  await expect(s.chat.locator('.ans')).toHaveCount(2);
  // As duas respostas têm o trecho, e as duas mostram o marcador aceso.
  await expect(s.chat.getByRole('button', { name: 'Tirar das palavras salvas: to meet you', exact: true })).toHaveCount(2);

  await s.chat.getByRole('tab', { name: 'Palavras' }).click();
  await expect(s.chat.locator('.w')).toHaveCount(1);
});

test('busca nas palavras salvas e "Ouvir todas" toca a lista e volta ao normal', async () => {
  await s.chat.getByRole('button', { name: /Nice to meet you/ }).click();
  await s.chat.getByRole('button', { name: 'Salvar nas palavras: Nice', exact: true }).click();
  await s.chat.getByRole('button', { name: 'Salvar nas palavras: to meet you', exact: true }).click();
  await s.chat.getByRole('tab', { name: 'Palavras' }).click();
  await expect(s.chat.locator('.w')).toHaveCount(2);

  await s.chat.getByLabel('Buscar nas palavras salvas').fill('conhecer');
  await expect(s.chat.locator('.w')).toHaveCount(1);
  await s.chat.getByLabel('Buscar nas palavras salvas').fill('xyzxyz');
  await expect(s.chat.getByRole('heading', { name: 'Nada encontrado' })).toBeVisible();
  await s.chat.getByLabel('Buscar nas palavras salvas').fill('');
  await expect(s.chat.locator('.w')).toHaveCount(2);

  await s.chat.getByRole('button', { name: 'Ouvir todas' }).click();
  await expect(s.chat.getByRole('button', { name: 'Parar' })).toBeVisible();
  await expect(s.chat.getByRole('button', { name: 'Ouvir todas' })).toBeVisible();
  // A etiqueta discreta mostra quem falou (aqui, a voz de teste).
  await expect(s.chat.locator('.rodape')).toHaveText('Voz: voz de teste');
});

test('ouvir uma frase mostra o botão tocando e termina sozinho', async () => {
  await s.chat.getByRole('button', { name: /Nice to meet you/ }).click();
  const ouvir = s.chat.getByRole('button', { name: 'Ouvir a frase inteira' });
  await ouvir.click();
  await expect(s.chat.locator('.rodape')).toHaveText('Voz: voz de teste');
  await expect(ouvir).not.toHaveClass(/tocando/);
});
