import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { abrirApp, paginaDe } from './app';
import { print } from './prints';

// Valor inventado só para os testes; nunca é enviado a lugar nenhum.
const CHAVE_DE_TESTE = 'chave-inventada-para-teste-0123456789';

/** Junta o texto de todos os arquivos da pasta de dados (para provar que a chave não vazou para o disco). */
function textoDoDisco(dir: string): string {
  return readdirSync(dir)
    .map((nome) => {
      try {
        return readFileSync(join(dir, nome), 'utf8');
      } catch {
        return '';
      }
    })
    .join('\n');
}

test('sem chave e sem conta: o pedido de entrar leva às Preferências, onde a chave fica só como "configurada"', async () => {
  // Sem INGLES_TUTOR=falso e sem chave: o tutor real recusa antes de qualquer rede.
  const s = await abrirApp({ INGLES_TUTOR: '' });
  try {
    const caixa = s.chat.getByLabel('Frase para traduzir e explicar');
    await caixa.fill('nice to meet you');
    await caixa.press('Enter');

    const alerta = s.chat.getByRole('alert');
    await expect(alerta).toContainText('Entre na sua conta para usar o tutor');
    await expect(alerta.getByRole('button', { name: 'Tentar de novo' })).toHaveCount(0);
    await alerta.getByRole('button', { name: 'Abrir Preferências' }).click();

    const prefs = await paginaDe(s.app, '/prefs/');
    const campo = prefs.getByLabel('Chave da API do Claude');
    await expect(campo).toHaveAttribute('type', 'password');
    await expect(prefs.locator('.selo').first()).toHaveText('não configurada');

    await campo.fill(CHAVE_DE_TESTE);
    await prefs.getByRole('button', { name: 'Salvar' }).first().click();
    await expect(prefs.locator('.selo').first()).toHaveText('configurada');
    // O campo esvazia na hora e a tela nunca mostra o valor.
    await expect(campo).toHaveValue('');
    expect(await prefs.locator('body').innerText()).not.toContain(CHAVE_DE_TESTE);

    // A API que a tela enxerga devolve só "configurada", nunca a chave.
    const publica = await prefs.evaluate(() => (globalThis as unknown as { ingles: { config: { obter(): Promise<unknown> } } }).ingles.config.obter());
    expect(JSON.stringify(publica)).not.toContain(CHAVE_DE_TESTE);
    expect(publica).toMatchObject({ chaveClaude: 'configurada', chaveClaudeOrigem: 'preferencias' });

    await prefs.getByRole('button', { name: 'Remover' }).first().click();
    await expect(prefs.locator('.selo').first()).toHaveText('não configurada');
  } finally {
    await s.encerrar();
  }
});

test('chave vinda da variável de ambiente: diz a origem e não oferece "Remover"', async () => {
  const s = await abrirApp({ ANTHROPIC_API_KEY: CHAVE_DE_TESTE, FISH_API_KEY: CHAVE_DE_TESTE });
  try {
    await s.app.evaluate(() => {
      (globalThis as unknown as { __ingles: { janelas: { abrirPreferencias(): void } } }).__ingles.janelas.abrirPreferencias();
    });
    const prefs = await paginaDe(s.app, '/prefs/');
    const campoClaude = prefs.locator('.campo', { has: prefs.getByLabel('Chave da API do Claude') });
    await expect(campoClaude.locator('.selo')).toHaveText('configurada pela variável de ambiente');
    await expect(campoClaude.getByRole('button', { name: 'Remover' })).toBeHidden();
    await expect(campoClaude).toContainText('ANTHROPIC_API_KEY');
    // A chave da voz online segue a mesma regra; o identificador da voz (sem variável) continua "não configurada".
    const campoFish = prefs.locator('.campo', { has: prefs.getByLabel('Chave da voz online') });
    await expect(campoFish.locator('.selo')).toHaveText('configurada pela variável de ambiente');
    await expect(campoFish.getByRole('button', { name: 'Remover' })).toBeHidden();
    const voz = prefs.locator('.campo', { has: prefs.getByLabel('Identificador da voz online') });
    await expect(voz.locator('.selo')).toHaveText('não configurada');
    expect(await prefs.locator('body').innerText()).not.toContain(CHAVE_DE_TESTE);
  } finally {
    await s.encerrar();
  }
});

test('a chave salva passa pelo cofre: o valor não aparece solto em nenhum arquivo do app', async () => {
  // O cofre falso só põe um prefixo; o que importa é que o valor não aparece "solto" em nenhum JSON.
  const s = await abrirApp({ INGLES_TUTOR: '' });
  try {
    await s.chat.getByRole('button', { name: /Nice to meet you/ }).click();
    await s.chat.getByRole('button', { name: 'Abrir Preferências' }).click();
    const prefs = await paginaDe(s.app, '/prefs/');
    await prefs.getByLabel('Chave da API do Claude').fill(CHAVE_DE_TESTE);
    await prefs.getByRole('button', { name: 'Salvar' }).first().click();
    await expect(prefs.locator('.selo').first()).toHaveText('configurada');
    const disco = textoDoDisco(s.dados);
    expect(disco).not.toContain(CHAVE_DE_TESTE);
  } finally {
    await s.encerrar();
  }
});

test('sem cofre de senhas (Linux sem keyring): avisa, não deixa salvar e recomenda a variável de ambiente', async () => {
  const s = await abrirApp({ INGLES_COFRE: 'indisponivel' });
  try {
    await s.app.evaluate(() => {
      (globalThis as unknown as { __ingles: { janelas: { abrirPreferencias(): void } } }).__ingles.janelas.abrirPreferencias();
    });
    const prefs = await paginaDe(s.app, '/prefs/');
    const aviso = prefs.getByRole('alert');
    await expect(aviso).toContainText('Este computador não tem um cofre de senhas');
    await expect(aviso).toContainText('ANTHROPIC_API_KEY');
    await expect(prefs.getByLabel('Chave da API do Claude')).toBeDisabled();
    await expect(prefs.getByRole('button', { name: 'Salvar' }).first()).toBeDisabled();
  } finally {
    await s.encerrar();
  }
});

test('o modelo digitado nas Preferências passa a valer', async () => {
  const s = await abrirApp();
  try {
    await s.app.evaluate(() => {
      (globalThis as unknown as { __ingles: { janelas: { abrirPreferencias(): void } } }).__ingles.janelas.abrirPreferencias();
    });
    const prefs = await paginaDe(s.app, '/prefs/');
    const modelo = prefs.getByLabel('Modelo');
    // Vazio = usa o padrão, que aparece como sugestão no campo.
    await expect(modelo).toHaveValue('');
    await expect(modelo).toHaveAttribute('placeholder', 'claude-sonnet-5-5');
    await modelo.fill('claude-haiku-5');
    await modelo.press('Enter');
    await expect
      .poll(() => s.app.evaluate(() => (globalThis as unknown as { __ingles: { config: { modeloEfetivo(): string } } }).__ingles.config.modeloEfetivo()))
      .toBe('claude-haiku-5');
  } finally {
    await s.encerrar();
  }
});

test('Preferências e etiqueta de voz não citam o nome do motor (Kokoro, Whisper, Fish)', async () => {
  const s = await abrirApp();
  try {
    await s.app.evaluate(() => {
      (globalThis as unknown as { __ingles: { janelas: { abrirPreferencias(): void } } }).__ingles.janelas.abrirPreferencias();
    });
    const prefs = await paginaDe(s.app, '/prefs/');
    await expect(prefs.getByLabel('Tipo de voz natural')).toBeVisible();
    // Só o rótulo amigável aparece (nem o id técnico, tipo af_heart).
    await expect(prefs.getByLabel('Tipo de voz natural').locator('option')).toHaveText([
      'Feminina americana',
      'Masculina americana',
      'Feminina britânica',
      'Masculina britânica',
    ]);
    await expect(prefs.getByLabel('Voz', { exact: true }).locator('option')).toHaveText([
      'Automática (a melhor voz disponível)',
      'Voz natural (baixada no computador)',
      'Voz online (precisa de chave e voz)',
      'Voz do sistema',
    ]);
    const visivel = await prefs.locator('body').innerText();
    // As opções de <select> não entram no innerText em todo SO: junta também o texto delas.
    const opcoes = await prefs.locator('option').allTextContents();
    const tudo = [visivel, ...opcoes].join('\n');
    expect(tudo).not.toMatch(/kokoro|whisper|fish|af_heart|am_michael|bf_emma|bm_george/i);
    expect(await s.chat.locator('body').innerText()).not.toMatch(/kokoro|whisper|fish/i);
    await print(prefs, 'prefs-voz-sem-nome-de-motor');
  } finally {
    await s.encerrar();
  }
});
