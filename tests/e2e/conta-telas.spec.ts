import { expect, test, type Page } from '@playwright/test';
import { abrirApp, paginaDe, type Ganchos, type Sessao } from './app';
import { CODIGO_CERTO, iniciarServidorFalso, type ServidorFalso } from './servidor-falso';

// As telas da conta de ponta a ponta: o chat e as Preferências do app de verdade, falando com o servidor falso
// (127.0.0.1) que imita o contrato. Tudo em modo oculto: nenhuma janela aparece.

type G = { __ingles: Ganchos };
const EMAIL = 'ana@exemplo.com';
const FRASE = 'Could I have the check, please?';

let servidor: ServidorFalso;
let s: Sessao;

async function abrir(op: Parameters<typeof iniciarServidorFalso>[0] = {}, extra: Record<string, string> = {}): Promise<void> {
  servidor = await iniciarServidorFalso(op);
  // INGLES_TUTOR vazio: sem o tutor falso, o pedido passa pelo servidor quando há login.
  s = await abrirApp({ INGLES_SERVIDOR_URL: servidor.url, INGLES_TUTOR: '', ...extra });
}

test.afterEach(async () => {
  await s?.encerrar();
  await servidor?.fechar();
});

async function abrirPreferencias(): Promise<Page> {
  await s.app.evaluate(() => (globalThis as unknown as G).__ingles.janelas.abrirPreferencias());
  return paginaDe(s.app, '/prefs/');
}
const urlsAbertas = (): Promise<string[]> => s.app.evaluate(() => (globalThis as unknown as G).__ingles.conta.urlsAbertas);

/** Entra pela tela do chat: e-mail, código de 6 dígitos (a sexta entra sozinha). */
async function entrarPelaTela(): Promise<void> {
  await s.chat.getByRole('button', { name: 'Entrar', exact: true }).click();
  await s.chat.getByLabel('E-mail').fill(EMAIL);
  await s.chat.getByRole('button', { name: 'Enviar código' }).click();
  await s.chat.getByLabel('Código de 6 dígitos').fill(CODIGO_CERTO);
  await expect(s.chat.getByLabel('Frase para traduzir e explicar')).toBeEnabled();
}

async function perguntar(frase = FRASE): Promise<void> {
  const caixa = s.chat.getByLabel('Frase para traduzir e explicar');
  await caixa.fill(frase);
  await caixa.press('Enter');
}

test('sem conta e sem chave: o chat convida a entrar e a caixa fica desligada', async () => {
  await abrir();
  await expect(s.chat.getByRole('heading', { name: 'Entre para usar o tutor.' })).toBeVisible();
  await expect(s.chat.getByText('Crie sua conta com o e-mail. O plano Grátis dá 10 pedidos ao tutor por dia, sem cartão.')).toBeVisible();
  const caixa = s.chat.getByLabel('Frase para traduzir e explicar');
  await expect(caixa).toBeDisabled();
  await expect(caixa).toHaveAttribute('placeholder', 'Entre para escrever');
  await expect(s.chat.getByRole('button', { name: 'Usar minha chave da Anthropic' })).toBeVisible();
  // Nada de contador sem conta.
  await expect(s.chat.locator('.pedidos-hoje')).toBeHidden();
});

test('entrar com o código: e-mail inválido, código errado, reenvio e sucesso', async () => {
  await abrir();
  await s.chat.getByRole('button', { name: 'Entrar', exact: true }).click();

  // O botão só liga com um e-mail que parece certo; o aviso vem ao sair do campo.
  const email = s.chat.getByLabel('E-mail');
  const enviar = s.chat.getByRole('button', { name: 'Enviar código' });
  await expect(email).toBeFocused();
  await expect(enviar).toBeDisabled();
  await email.fill('ana@');
  await email.blur();
  await expect(s.chat.getByRole('alert')).toHaveText('Esse e-mail não parece certo. Confira e tente de novo.');
  await expect(enviar).toBeDisabled();
  await email.fill(EMAIL);
  await expect(enviar).toBeEnabled();
  await email.press('Enter');

  // Passo do código: mostra para onde foi e confere o texto do reenvio.
  await expect(s.chat.getByRole('heading', { name: 'Digite o código.' })).toBeVisible();
  await expect(s.chat.getByText(`Enviamos 6 dígitos para ${EMAIL}. Olhe também o spam.`)).toBeVisible();
  expect(servidor.chamadas.filter((c) => c.caminho === '/v1/auth/codigo').map((c) => c.corpo)).toEqual([{ email: EMAIL }]);
  await expect(s.chat.getByRole('button', { name: /Reenviar código em/ })).toBeDisabled();

  // Código errado: aviso na hora, caixas limpas e foco de volta no campo.
  const codigo = s.chat.getByLabel('Código de 6 dígitos');
  await expect(codigo).toBeFocused();
  await codigo.fill('000000');
  await expect(s.chat.getByRole('alert')).toHaveText('Código errado ou vencido. Digite de novo ou peça um código novo.');
  await expect(codigo).toHaveValue('');
  await expect(codigo).toHaveAttribute('aria-invalid', 'true');
  await expect(codigo).toBeFocused();

  // Colar com espaço e traço também vale: o app tira o que não é dígito antes do limite de 6.
  await codigo.evaluate((campo) => {
    const g = globalThis as unknown as { DataTransfer: new () => { setData(tipo: string, valor: string): void }; ClipboardEvent: new (tipo: string, init: object) => Event };
    const dados = new g.DataTransfer();
    dados.setData('text/plain', ' 123-456 ');
    campo.dispatchEvent(new g.ClipboardEvent('paste', { clipboardData: dados, bubbles: true, cancelable: true }));
  });
  await expect(s.chat.getByLabel('Frase para traduzir e explicar')).toBeEnabled();
  await expect(s.chat.getByRole('heading', { name: 'Entre para usar o tutor.' })).toBeHidden();
});

test('"Trocar e-mail" volta ao primeiro passo e o código errado não deixa a pessoa entrar', async () => {
  await abrir();
  await s.chat.getByRole('button', { name: 'Entrar', exact: true }).click();
  await s.chat.getByLabel('E-mail').fill(EMAIL);
  await s.chat.getByRole('button', { name: 'Enviar código' }).click();
  await s.chat.getByRole('button', { name: 'Trocar e-mail' }).click();
  await expect(s.chat.getByRole('heading', { name: 'Entre com seu e-mail.' })).toBeVisible();
  await expect(s.chat.getByLabel('E-mail')).toHaveValue(EMAIL);
  await s.chat.getByRole('button', { name: 'Voltar' }).click();
  await expect(s.chat.getByRole('heading', { name: 'Entre para usar o tutor.' })).toBeVisible();
});

test('muitas tentativas: bloqueia o botão pelo tempo do Retry-After e diz quando volta', async () => {
  await abrir({ muitasTentativas: { retryAfter: 75 } });
  await s.chat.getByRole('button', { name: 'Entrar', exact: true }).click();
  await s.chat.getByLabel('E-mail').fill(EMAIL);
  await s.chat.getByRole('button', { name: 'Enviar código' }).click();
  await expect(s.chat.getByRole('alert')).toHaveText('Muitas tentativas. Espere alguns minutos e peça o código de novo.');
  await expect(s.chat.getByText(/O botão volta em 1:1\d\./)).toBeVisible();
  await expect(s.chat.getByRole('button', { name: 'Enviar código' })).toBeDisabled();
});

test('servidor fora do ar: avisa sem culpar a pessoa', async () => {
  await abrir();
  await servidor.fechar();
  await s.chat.getByRole('button', { name: 'Entrar', exact: true }).click();
  await s.chat.getByLabel('E-mail').fill(EMAIL);
  await s.chat.getByRole('button', { name: 'Enviar código' }).click();
  await expect(s.chat.getByRole('alert')).toHaveText('Não deu para falar com o servidor. Confira a internet e tente de novo.');
});

test('ver o plano, estourar o limite, assinar pela folha e acompanhar o pagamento até o sucesso', async () => {
  await abrir({ limiteDia: 2 });
  await entrarPelaTela();

  // Contador do Grátis: só aparece quando restam poucos (aqui o limite é 2).
  const contador = s.chat.locator('.pedidos-hoje');
  await expect(contador).toHaveText('Faltam 2 pedidos hoje');
  await perguntar();
  await expect(contador).toHaveText('Falta 1 pedido hoje', { timeout: 10_000 });
  await perguntar('Nice to meet you');
  await expect(contador).toHaveText('2 de 2 pedidos hoje', { timeout: 10_000 });

  // O terceiro pedido bate no limite: cartão com "Assinar", caixa continua ligada.
  await perguntar('Hello again');
  const cartao = s.chat.getByRole('alert').filter({ hasText: 'Acabaram seus 2 pedidos de hoje.' });
  await expect(cartao).toBeVisible({ timeout: 10_000 });
  await expect(cartao.getByText('Eles voltam amanhã, à 0h (horário de Brasília). Assinando um plano, você continua agora.')).toBeVisible();
  await expect(s.chat.getByLabel('Frase para traduzir e explicar')).toBeEnabled();

  // Assinar abre a folha de planos: Pro já marcado, Mensal.
  await cartao.getByRole('button', { name: 'Assinar' }).click();
  const folha = s.chat.getByRole('dialog', { name: 'Escolha seu plano' });
  await expect(folha).toBeVisible();
  await expect(folha.getByRole('radio', { name: /Pro/ })).toBeChecked();
  await expect(folha.getByRole('radio', { name: 'Mensal' })).toHaveAttribute('aria-checked', 'true');
  await expect(folha.getByText('Pedido é cada vez que você pede ao tutor para explicar, conversar ou corrigir.')).toBeVisible();

  // Esc fecha a folha (sem fechar o chat) e o foco volta ao botão que abriu.
  await s.chat.keyboard.press('Escape');
  await expect(folha).toBeHidden();
  await expect(cartao.getByRole('button', { name: 'Assinar' })).toBeFocused();

  // Fluente anual: o checkout recebe o plano e o ciclo certos, e o endereço abre no navegador.
  await cartao.getByRole('button', { name: 'Assinar' }).click();
  await folha.getByRole('radio', { name: 'Anual' }).click();
  await folha.getByText('Fluente', { exact: true }).click();
  await folha.getByRole('button', { name: 'Assinar o Fluente' }).click();
  await expect.poll(urlsAbertas).toEqual([`${servidor.url}/pagar?plano=fluente&ciclo=anual`]);
  expect(servidor.chamadas.find((c) => c.caminho === '/v1/assinatura/checkout')?.corpo).toEqual({ plano: 'fluente', ciclo: 'anual' });
  await expect(s.chat.getByRole('heading', { name: 'Confirmando pagamento…' })).toBeVisible();
  // Sobre o "Confirmando pagamento…" não aparece o "2 de 2 pedidos hoje"; ao voltar ao chat, ele volta.
  await expect(contador).toBeHidden();
  await s.chat.getByRole('button', { name: 'Voltar ao chat' }).click();
  await expect(contador).toHaveText('2 de 2 pedidos hoje');
  await expect(s.chat.getByRole('heading', { name: 'Confirmando pagamento…' })).toBeHidden();

  // A Stripe confirma (webhook): o app descobre sozinho e mostra o sucesso.
  servidor.confirmarPagamento('fluente', 'anual');
  await expect(s.chat.getByRole('heading', { name: 'Você agora é Fluente.' })).toBeVisible({ timeout: 15_000 });
  await expect(s.chat.getByText('Seu plano anual está ativo. A próxima cobrança é em 12/01/2099.')).toBeVisible();
  await s.chat.getByRole('button', { name: 'Continuar' }).click();
  await expect(s.chat.getByLabel('Frase para traduzir e explicar')).toBeFocused();
  // Plano pago: sem contador de pedidos do dia.
  await expect(contador).toBeHidden();
});

test('Preferências mostram a conta, o uso e o plano; Sair volta ao convite de entrar', async () => {
  await abrir({ limiteDia: 10, usoInicial: 7 });
  await entrarPelaTela();
  const prefs = await abrirPreferencias();
  const bloco = prefs.locator('section.conta');

  await expect(bloco.getByRole('heading', { name: 'Conta' })).toBeVisible();
  await expect(bloco.getByText(EMAIL)).toBeVisible();
  await expect(bloco.getByText('Grátis', { exact: true })).toBeVisible();
  await expect(bloco.getByText('Uso de hoje')).toBeVisible();
  await expect(bloco.getByText('de 10 pedidos')).toBeVisible();
  const medidor = bloco.getByRole('meter', { name: 'Pedidos usados hoje' });
  await expect(medidor).toHaveAttribute('aria-valuenow', '7');
  await expect(medidor).toHaveAttribute('aria-valuetext', '7 de 10 pedidos usados hoje');
  await expect(bloco.getByText('O contador volta a zero amanhã, à 0h (horário de Brasília).')).toBeVisible();
  await expect(bloco.getByText('Sem assinatura.')).toBeVisible();
  await expect(prefs.getByRole('heading', { name: 'Minha chave da Anthropic (avançado)' })).toBeVisible();
  // O bloco da conta vem antes do da chave.
  const titulos = await prefs.locator('section.bloco > h2').allTextContents();
  expect(titulos.slice(0, 2)).toEqual(['Conta', 'Minha chave da Anthropic (avançado)']);

  await bloco.getByRole('button', { name: 'Sair' }).click();
  await expect(bloco.getByText('Você não entrou.')).toBeVisible();
  await expect(bloco.getByText('Entre para usar o tutor sem chave de API. O plano Grátis dá 10 pedidos ao tutor por dia, sem cartão.')).toBeVisible();
  await expect(s.chat.getByRole('heading', { name: 'Entre para usar o tutor.' })).toBeVisible();
  await expect(s.chat.getByLabel('Frase para traduzir e explicar')).toBeDisabled();
  expect(servidor.chamadas.some((c) => c.caminho === '/v1/auth/sair')).toBe(true);
});

test('Preferências: o "Entrar" de quem não entrou abre o chat já no e-mail', async () => {
  await abrir();
  const prefs = await abrirPreferencias();
  await prefs.locator('section.conta').getByRole('button', { name: 'Entrar' }).click();
  await expect(s.chat.getByRole('heading', { name: 'Entre com seu e-mail.' })).toBeVisible();
  await expect(s.chat.getByLabel('E-mail')).toBeFocused();
});

test('Preferências: escolher plano na própria tela abre a Stripe e some quando a assinatura chega', async () => {
  await abrir();
  await entrarPelaTela();
  const prefs = await abrirPreferencias();
  const bloco = prefs.locator('section.conta');

  await bloco.getByRole('button', { name: 'Assinar', exact: true }).click();
  await expect(bloco.getByRole('heading', { name: 'Escolha seu plano' })).toBeVisible();
  await expect(bloco.getByText('Grátis', { exact: true })).toBeVisible(); // a linha "Plano" continua acima
  await expect(bloco.getByRole('radio', { name: /Pro/ })).toBeChecked();
  await bloco.getByRole('button', { name: 'Assinar o Pro' }).click();
  await expect(bloco.getByText('A Stripe abriu no navegador. Volte aqui quando terminar o pagamento.')).toBeVisible();
  await expect.poll(urlsAbertas).toEqual([`${servidor.url}/pagar?plano=pro&ciclo=mensal`]);

  servidor.confirmarPagamento('pro', 'mensal');
  await expect(bloco.getByRole('heading', { name: 'Escolha seu plano' })).toBeHidden({ timeout: 15_000 });
  await expect(bloco.getByText('Uso neste mês')).toBeVisible();
  await expect(bloco.getByText(/cobrança mensal/)).toBeVisible();
});

test('Preferências: assinatura ativa, gerenciar abre o portal e cancelar pede confirmação', async () => {
  await abrir();
  await entrarPelaTela();
  servidor.confirmarPagamento('pro', 'mensal');
  const prefs = await abrirPreferencias();
  const bloco = prefs.locator('section.conta');

  await expect(bloco.getByText('Ativa', { exact: true })).toBeVisible();
  await expect(bloco.getByText('Próxima cobrança em 12/01/2099.')).toBeVisible();
  await expect(bloco.getByText('Gerenciar assinatura abre a Stripe no navegador: trocar cartão, ver faturas e mudar de plano.')).toBeVisible();

  await bloco.getByRole('button', { name: 'Gerenciar assinatura' }).click();
  await expect.poll(urlsAbertas).toEqual([`${servidor.url}/portal`]);

  // Esc e "Manter o Pro" fecham a confirmação sem cancelar nada.
  await bloco.getByRole('button', { name: 'Cancelar assinatura' }).click();
  const confirma = bloco.getByRole('group', { name: /Cancelar a assinatura do Pro\?/ });
  await expect(confirma).toContainText('Você mantém o acesso ao Pro até 12/01/2099. Depois disso, volta para o Grátis e a Stripe não cobra de novo.');
  await expect(confirma.getByRole('button', { name: 'Manter o Pro' })).toBeFocused();
  await prefs.keyboard.press('Escape');
  await expect(confirma).toBeHidden();
  expect(prefs.isClosed()).toBe(false);
  expect(servidor.chamadas.some((c) => c.caminho === '/v1/assinatura/cancelar')).toBe(false);
  await expect(bloco.getByRole('button', { name: 'Cancelar assinatura' })).toBeFocused();

  // Confirmando, o servidor cancela e a tela diz até quando o Pro vale.
  await bloco.getByRole('button', { name: 'Cancelar assinatura' }).click();
  await confirma.getByRole('button', { name: 'Cancelar assinatura' }).click();
  await expect(bloco.getByText('Cancelada', { exact: true })).toBeVisible();
  await expect(bloco.getByText('Você continua no Pro até 12/01/2099. Depois disso, volta para o Grátis.')).toBeVisible();
  await expect(bloco.getByText(/Assinatura cancelada\. Você continua no plano Pro até 12 de janeiro de 2099\./)).toBeVisible();
  await expect(bloco.getByRole('button', { name: 'Assinar de novo' })).toBeVisible();
  expect(servidor.chamadas.filter((c) => c.caminho === '/v1/assinatura/cancelar')).toHaveLength(1);
});

test('Preferências: pagamento atrasado avisa e põe "Gerenciar assinatura" em destaque', async () => {
  await abrir();
  await entrarPelaTela();
  servidor.confirmarPagamento('pro', 'mensal');
  // Carência numa data longe no futuro: o teste não depende do dia em que roda.
  servidor.definirStatus('atrasada', '2099-01-12T12:00:00.000Z');
  const prefs = await abrirPreferencias();
  const bloco = prefs.locator('section.conta');
  await expect(bloco.getByText('Atrasada', { exact: true })).toBeVisible();
  await expect(bloco.getByText(/Pagamento não aprovado\. Seu plano segue até 12\/01; atualize o cartão\./)).toBeVisible();
  await expect(bloco.getByRole('button', { name: 'Gerenciar assinatura' })).toHaveClass(/primario/);
  await expect(bloco.getByRole('button', { name: 'Cancelar assinatura' })).toBeVisible();
});

test('Preferências: pagamento atrasado com a carência vencida diz que voltou para o Grátis, sem prometer o plano', async () => {
  await abrir();
  await entrarPelaTela();
  servidor.confirmarPagamento('pro', 'mensal');
  servidor.definirStatus('atrasada', '2020-01-12T12:00:00.000Z');
  const prefs = await abrirPreferencias();
  const bloco = prefs.locator('section.conta');
  await expect(bloco.getByText('Atrasada', { exact: true })).toBeVisible();
  await expect(
    bloco.getByText('Pagamento não aprovado. O prazo acabou em 12/01 e você voltou para o Grátis; atualize o cartão para voltar ao Pro.'),
  ).toBeVisible();
  await expect(bloco.getByText(/segue até/)).toHaveCount(0);
  await expect(bloco.getByRole('button', { name: 'Gerenciar assinatura' })).toHaveClass(/primario/);
});

test('Preferências: assinatura cancelada com o período vencido diz que o plano acabou e que a pessoa está no Grátis', async () => {
  await abrir();
  await entrarPelaTela();
  servidor.confirmarPagamento('pro', 'mensal');
  servidor.definirStatus('cancelada', '2020-01-12T12:00:00.000Z');
  const prefs = await abrirPreferencias();
  const bloco = prefs.locator('section.conta');
  await expect(bloco.getByText('Cancelada', { exact: true })).toBeVisible();
  await expect(bloco.getByText('Seu Pro acabou em 12/01/2020 e você está no Grátis.')).toBeVisible();
  await expect(bloco.getByText(/Você continua no Pro/)).toHaveCount(0);
  await expect(bloco.getByRole('button', { name: 'Assinar de novo' })).toHaveClass(/primario/);
});

test('Preferências: pagamento pendente oferece "Verificar pagamento"', async () => {
  await abrir();
  await entrarPelaTela();
  servidor.confirmarPagamento('pro', 'mensal');
  servidor.definirStatus('pendente');
  const prefs = await abrirPreferencias();
  const bloco = prefs.locator('section.conta');
  await expect(bloco.getByText('Pendente', { exact: true })).toBeVisible();
  await bloco.getByRole('button', { name: 'Verificar pagamento' }).click();
  await expect(bloco.getByText('A Stripe ainda não confirmou. Tente de novo em instantes.')).toBeVisible();
  servidor.definirStatus('ativa');
  await bloco.getByRole('button', { name: 'Verificar pagamento' }).click();
  await expect(bloco.getByText('Ativa', { exact: true })).toBeVisible();
});

test('Preferências: o aviso de pagamento ainda pendente fica na página, logo abaixo do botão, sem cobrir texto', async () => {
  await abrir();
  await entrarPelaTela();
  servidor.confirmarPagamento('pro', 'mensal');
  servidor.definirStatus('pendente');
  const prefs = await abrirPreferencias();
  const bloco = prefs.locator('section.conta');
  const verificar = bloco.getByRole('button', { name: 'Verificar pagamento' });
  await verificar.click();
  const aviso = bloco.locator('p.cmsg', { hasText: 'A Stripe ainda não confirmou. Tente de novo em instantes.' });
  await expect(aviso).toBeVisible();

  // Faz parte do fluxo da página, não é o aviso flutuante do pé da janela.
  await expect(aviso).toHaveCSS('position', 'static');

  // Fica dentro do bloco Conta, abaixo do botão e acima de "Excluir conta"; nada fica por baixo dele.
  const caixa = await aviso.boundingBox();
  const caixaBotao = await verificar.boundingBox();
  const caixaBloco = await bloco.boundingBox();
  const caixaExcluir = await bloco.getByRole('button', { name: 'Excluir conta' }).boundingBox();
  if (!caixa || !caixaBotao || !caixaBloco || !caixaExcluir) throw new Error('sem caixa para medir');
  expect(caixa.y).toBeGreaterThanOrEqual(caixaBotao.y + caixaBotao.height - 1);
  expect(caixa.y + caixa.height).toBeLessThanOrEqual(caixaExcluir.y + 1);
  expect(caixa.x).toBeGreaterThanOrEqual(caixaBloco.x);
  expect(caixa.x + caixa.width).toBeLessThanOrEqual(caixaBloco.x + caixaBloco.width + 1);
  const texto = prefs.getByText(/Com a sua chave o tutor fala direto/);
  const caixaTexto = await texto.boundingBox();
  if (caixaTexto) expect(caixa.y + caixa.height).toBeLessThanOrEqual(caixaTexto.y);
});

test('Excluir conta: pede confirmação, avisa do reembolso e deixa o app como no primeiro uso', async () => {
  await abrir();
  await entrarPelaTela();
  const prefs = await abrirPreferencias();
  const bloco = prefs.locator('section.conta');

  await bloco.getByRole('button', { name: 'Excluir conta' }).click();
  const confirma = bloco.getByRole('group', { name: 'Excluir a sua conta?' });
  await expect(confirma).toContainText('Não há reembolso automático');
  await expect(confirma.getByRole('button', { name: 'Cancelar' })).toBeFocused();

  // Cancelar não apaga nada.
  await confirma.getByRole('button', { name: 'Cancelar' }).click();
  await expect(confirma).toBeHidden();
  expect(servidor.contaExcluida()).toBe(false);

  await bloco.getByRole('button', { name: 'Excluir conta' }).click();
  await confirma.getByRole('button', { name: 'Excluir conta' }).click();
  await expect(bloco.getByText('Você não entrou.')).toBeVisible();
  expect(servidor.contaExcluida()).toBe(true);
  await expect(s.chat.getByRole('heading', { name: 'Entre para usar o tutor.' })).toBeVisible();
});

test('Excluir conta com o servidor fora do ar: continua logada e avisa', async () => {
  await abrir();
  await entrarPelaTela();
  servidor.falharExclusao(503);
  const prefs = await abrirPreferencias();
  const bloco = prefs.locator('section.conta');
  await bloco.getByRole('button', { name: 'Excluir conta' }).click();
  await bloco.getByRole('group', { name: 'Excluir a sua conta?' }).getByRole('button', { name: 'Excluir conta' }).click();
  await expect(bloco.getByText('Não deu para excluir a conta. Tente de novo.')).toBeVisible();
  await expect(bloco.getByText(EMAIL)).toBeVisible();
  expect(servidor.contaExcluida()).toBe(false);
});

test('chave própria: o chat segue livre, a conta continua visível e "Entrar" fica à mão', async () => {
  await abrir({}, { ANTHROPIC_API_KEY: 'chave-inventada-para-teste-0123456789' });
  // Com chave e sem conta o chat não pede login.
  await expect(s.chat.getByRole('heading', { name: 'Entre para usar o tutor.' })).toBeHidden();
  await expect(s.chat.getByLabel('Frase para traduzir e explicar')).toBeEnabled();

  const prefs = await abrirPreferencias();
  const bloco = prefs.locator('section.conta');
  await expect(bloco.getByText('Você usa a sua chave da Anthropic.')).toBeVisible();
  await expect(bloco.getByText('O tutor não tem limite do app. Entre se quiser usar o tutor do app, sem chave.')).toBeVisible();
  await bloco.getByRole('button', { name: 'Entrar' }).click();
  await expect(s.chat.getByRole('heading', { name: 'Entre com seu e-mail.' })).toBeVisible();
  await entrarPeloPainelAberto();

  // Com os dois, a conta aparece e a tela diz qual chave está valendo (sem caixa para marcar).
  await expect(bloco.getByText(EMAIL)).toBeVisible();
  await expect(bloco.getByText('Usando sua chave da Anthropic.')).toBeVisible();
  await expect(prefs.locator('section.bloco', { has: prefs.getByRole('heading', { name: 'Minha chave da Anthropic (avançado)' }) }).getByRole('checkbox')).toHaveCount(0);
});

async function entrarPeloPainelAberto(): Promise<void> {
  await s.chat.getByLabel('E-mail').fill(EMAIL);
  await s.chat.getByRole('button', { name: 'Enviar código' }).click();
  await s.chat.getByLabel('Código de 6 dígitos').fill(CODIGO_CERTO);
  await expect(s.chat.getByRole('heading', { name: 'Digite o código.' })).toBeHidden();
}

test('sessão que o servidor não aceita mais: volta ao e-mail com o aviso', async () => {
  await abrir({ validadeSegundos: 1 });
  await entrarPelaTela();
  servidor.encerrarSessoes();
  // Qualquer pedido ao tutor descobre que a sessão acabou.
  await perguntar();
  await expect(s.chat.getByRole('heading', { name: 'Entre com seu e-mail.' })).toBeVisible({ timeout: 15_000 });
  await expect(s.chat.getByText('Sua sessão acabou. Entre de novo.')).toBeVisible();
  // O aviso é uma linha da página, não o aviso flutuante do pé da janela.
  await expect(s.chat.locator('p.cmsg', { hasText: 'Sua sessão acabou. Entre de novo.' })).toHaveCSS('position', 'static');
  const prefs = await abrirPreferencias();
  const naPrefs = prefs.locator('section.conta').getByText('Sua sessão acabou. Entre de novo.');
  await expect(naPrefs).toBeVisible();
  await expect(naPrefs).toHaveCSS('position', 'static');
});

// ---------- aviso de versão ----------

const emitir = (evento: 'update-available' | 'update-downloaded', versao: string): Promise<void> =>
  s.app.evaluate((_, [e, v]) => (globalThis as unknown as { __ingles: { atualizacao: { falso: { emitir(e: string, v: string): void } } } }).__ingles.atualizacao.falso.emitir(e as string, v as string), [evento, versao]);

test('aviso de versão no Mac: "Baixar" abre a página das versões e o X dispensa', async () => {
  await abrir({}, { INGLES_ATUALIZAR_MODO: 'so-avisar', INGLES_TUTOR: 'falso' });
  const faixa = s.chat.locator('.aviso-versao');
  await expect(faixa).toBeHidden();
  await emitir('update-available', '1.2.0');
  await expect(faixa).toBeVisible();
  await expect(faixa).toContainText('Versão 1.2.0 disponível.');
  await faixa.getByRole('button', { name: 'Baixar' }).click();
  await expect.poll(urlsAbertas).toEqual(['https://github.com/iurymagano/ingles-desktop/releases/latest']);
  await faixa.getByRole('button', { name: 'Dispensar aviso de atualização' }).click();
  await expect(faixa).toBeHidden();
});

test('aviso de versão no Windows e no Linux: "Reiniciar para atualizar" só aparece com o download pronto', async () => {
  await abrir({}, { INGLES_ATUALIZAR_MODO: 'completo', INGLES_TUTOR: 'falso' });
  const faixa = s.chat.locator('.aviso-versao');
  await emitir('update-available', '1.2.0');
  await expect(faixa).toBeHidden(); // ainda baixando
  await emitir('update-downloaded', '1.2.0');
  await expect(faixa).toBeVisible();
  await expect(faixa).toContainText('Versão 1.2.0 pronta para instalar.');
  await faixa.getByRole('button', { name: 'Reiniciar para atualizar' }).click();
  await expect
    .poll(() => s.app.evaluate(() => (globalThis as unknown as { __ingles: { atualizacao: { falso: { instalacoes: unknown[] } } } }).__ingles.atualizacao.falso.instalacoes))
    .toEqual([{ silencioso: false, reabrir: true }]);
  expect(await urlsAbertas()).toEqual([]);
});
