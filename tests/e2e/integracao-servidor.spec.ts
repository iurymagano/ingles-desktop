import { expect, test, type Page } from '@playwright/test';
import { abrirApp, paginaDe, type Ganchos, type Sessao } from './app';
import { CODIGO_LOCAL, iniciarServidorReal, type ServidorReal } from './servidor-real';

// Integração de ponta a ponta: o APP de verdade falando com o SERVIDOR de verdade (servidor/, `npm run servidor:local`)
// em modo local, numa porta livre. Banco, login, tutor e pagamento do servidor são falsos e vivem na memória, então
// não há conta em nenhum serviço, nem segredo, nem gasto. O app roda em modo oculto: nenhuma janela aparece.
// A "página de pagamento" é aberta por uma requisição HTTP (sem navegador), que dispara o webhook de verdade.
//
// Rodar só este: npm run test:e2e:servidor   (projeto "integracao" do playwright.config.ts)

type G = { __ingles: Ganchos };
const EMAIL = 'ana@exemplo.com';
const LIMITE_GRATIS = 10;

let servidor: ServidorReal;
let s: Sessao;

test.beforeAll(async () => {
  servidor = await iniciarServidorReal();
});

test.afterAll(async () => {
  await servidor?.parar();
});

test.afterEach(async () => {
  await s?.encerrar();
});

const estadoDaConta = () =>
  s.app.evaluate(() => {
    const e = (globalThis as unknown as G).__ingles.conta.servico.estado();
    return { logada: e.logada, email: e.email, plano: e.conta?.plano ?? null, uso: e.conta?.uso ?? null, assinatura: e.conta?.assinatura ?? null };
  });
const usoHoje = async () => (await estadoDaConta()).uso?.hoje ?? -1;
const urlsAbertas = (): Promise<string[]> => s.app.evaluate(() => (globalThis as unknown as G).__ingles.conta.urlsAbertas);
const tokenDeAcesso = () => s.app.evaluate(() => (globalThis as unknown as G).__ingles.config.lerSessaoConta()?.tokenAcesso ?? null);

async function abrirPreferencias(): Promise<Page> {
  await s.app.evaluate(() => (globalThis as unknown as G).__ingles.janelas.abrirPreferencias());
  return paginaDe(s.app, '/prefs/');
}

async function perguntar(frase: string): Promise<void> {
  const caixa = s.chat.getByLabel('Frase para traduzir e explicar');
  await caixa.fill(frase);
  await caixa.press('Enter');
}

test('conta de ponta a ponta no servidor local: entrar, estourar o limite, assinar, gerenciar, cancelar e excluir', async () => {
  test.setTimeout(150_000);
  // INGLES_TUTOR vazio: o tutor falso do app fica desligado e o pedido vai de verdade ao servidor.
  s = await abrirApp({ INGLES_SERVIDOR_URL: servidor.url, INGLES_TUTOR: '' });

  await test.step('sem conta: o chat convida a entrar', async () => {
    await expect(s.chat.getByRole('heading', { name: 'Entre para usar o tutor.' })).toBeVisible();
    await expect(s.chat.getByLabel('Frase para traduzir e explicar')).toBeDisabled();
  });

  await test.step('entrar com o código 000000', async () => {
    await s.chat.getByRole('button', { name: 'Entrar', exact: true }).click();
    await s.chat.getByLabel('E-mail').fill(EMAIL);
    await s.chat.getByRole('button', { name: 'Enviar código' }).click();
    // Código errado primeiro: o servidor de verdade recusa e a tela avisa, sem sair do passo do código.
    await s.chat.getByLabel('Código de 6 dígitos').fill('111111');
    await expect(s.chat.getByRole('alert').filter({ hasText: /código/i }).first()).toBeVisible();
    await s.chat.getByLabel('Código de 6 dígitos').fill(CODIGO_LOCAL);
    await expect(s.chat.getByLabel('Frase para traduzir e explicar')).toBeEnabled();
    expect(await estadoDaConta()).toMatchObject({ logada: true, email: EMAIL, plano: 'gratis' });
    expect((await estadoDaConta()).uso).toMatchObject({ hoje: 0, limiteDia: LIMITE_GRATIS });
  });

  await test.step('explicar até estourar o limite do Grátis', async () => {
    const contador = s.chat.locator('.pedidos-hoje');
    await expect(contador).toBeHidden();
    for (let i = 1; i <= LIMITE_GRATIS; i++) {
      await perguntar(`Could you help me with this sentence number ${i}?`);
      await expect.poll(usoHoje, { timeout: 15_000 }).toBe(i);
    }
    await expect(contador).toHaveText(`${LIMITE_GRATIS} de ${LIMITE_GRATIS} pedidos hoje`);

    await perguntar('One more, please.');
    const cartao = s.chat.getByRole('alert').filter({ hasText: `Acabaram seus ${LIMITE_GRATIS} pedidos de hoje.` });
    await expect(cartao).toBeVisible({ timeout: 15_000 });
    // O pedido recusado não conta.
    expect(await usoHoje()).toBe(LIMITE_GRATIS);
  });

  await test.step('Assinar: a URL do pagamento falso, aberta por HTTP, dispara o webhook e a conta vira Pro', async () => {
    await s.chat.getByRole('alert').filter({ hasText: 'Acabaram seus' }).getByRole('button', { name: 'Assinar' }).click();
    const folha = s.chat.getByRole('dialog', { name: 'Escolha seu plano' });
    await expect(folha.getByRole('radio', { name: /Pro/ })).toBeChecked();
    await folha.getByRole('button', { name: 'Assinar o Pro' }).click();

    await expect.poll(async () => (await urlsAbertas()).length).toBe(1);
    const urlPagamento = (await urlsAbertas())[0] ?? '';
    expect(urlPagamento.startsWith(`${servidor.url}/local/pagar/`)).toBe(true);
    await expect(s.chat.getByRole('heading', { name: 'Confirmando pagamento…' })).toBeVisible();
    expect((await estadoDaConta()).plano).toBe('gratis');

    // Sem navegador: a "página de pagamento" é só uma requisição. O servidor aprova, manda o webhook assinado a si
    // mesmo e devolve a pessoa para a página de sucesso.
    const resposta = await fetch(urlPagamento);
    expect(resposta.ok).toBe(true);
    expect(new URL(resposta.url).pathname).toBe('/retorno/sucesso');

    await expect(s.chat.getByRole('heading', { name: 'Você agora é Pro.' })).toBeVisible({ timeout: 20_000 });
    const depois = await estadoDaConta();
    expect(depois.plano).toBe('pro');
    expect(depois.assinatura).toMatchObject({ plano: 'pro', ciclo: 'mensal', status: 'ativa' });

    await s.chat.getByRole('button', { name: 'Continuar' }).click();
    // Pro não tem limite por dia: o pedido que tinha batido passa.
    await perguntar('Now it should work.');
    await expect.poll(usoHoje, { timeout: 15_000 }).toBe(LIMITE_GRATIS + 1);
    expect((await estadoDaConta()).uso?.limiteDia).toBeNull();
    await expect(s.chat.locator('.pedidos-hoje')).toBeHidden();
  });

  const prefs = await abrirPreferencias();
  const bloco = prefs.locator('section.conta');

  await test.step('Gerenciar abre o portal da assinatura', async () => {
    await expect(bloco.getByText('Ativa', { exact: true })).toBeVisible();
    await bloco.getByRole('button', { name: 'Gerenciar assinatura' }).click();
    await expect.poll(async () => (await urlsAbertas()).at(-1)).toBe(`${servidor.url}/retorno/portal`);
    const resposta = await fetch(`${servidor.url}/retorno/portal`);
    expect(resposta.ok).toBe(true);
  });

  await test.step('Cancelar assinatura pede confirmação e mantém o Pro até o fim do período', async () => {
    await bloco.getByRole('button', { name: 'Cancelar assinatura' }).click();
    const confirma = bloco.getByRole('group', { name: /Cancelar a assinatura do Pro\?/ });
    await expect(confirma.getByRole('button', { name: 'Manter o Pro' })).toBeFocused();
    await confirma.getByRole('button', { name: 'Cancelar assinatura' }).click();
    await expect(bloco.getByText('Cancelada', { exact: true })).toBeVisible();
    await expect(bloco.getByText(/Você continua no Pro até \d{2}\/\d{2}\/\d{4}\. Depois disso, volta para o Grátis\./)).toBeVisible();
    await expect(bloco.getByRole('button', { name: 'Assinar de novo' })).toBeVisible();
    const depois = await estadoDaConta();
    expect(depois.plano).toBe('pro');
    expect(depois.assinatura).toMatchObject({ plano: 'pro', status: 'cancelada' });
  });

  await test.step('Excluir conta apaga tudo no servidor e o app volta a pedir entrada', async () => {
    const token = await tokenDeAcesso();
    expect(token).toBeTruthy();
    const antes = await fetch(`${servidor.url}/v1/conta`, { headers: { authorization: `Bearer ${token}` } });
    expect(antes.status).toBe(200);

    await bloco.getByRole('button', { name: 'Excluir conta' }).click();
    const confirma = bloco.getByRole('group', { name: 'Excluir a sua conta?' });
    await expect(confirma.getByRole('button', { name: 'Cancelar' })).toBeFocused();
    await confirma.getByRole('button', { name: 'Excluir conta' }).click();
    await expect(bloco.getByText('Você não entrou.')).toBeVisible();
    await expect(s.chat.getByRole('heading', { name: 'Entre para usar o tutor.' })).toBeVisible();
    expect(await estadoDaConta()).toMatchObject({ logada: false, email: null, plano: null });

    // O servidor de verdade não reconhece mais o token: a conta saiu do banco e do login.
    const depois = await fetch(`${servidor.url}/v1/conta`, { headers: { authorization: `Bearer ${token}` } });
    expect(depois.status).toBe(401);
  });
});
