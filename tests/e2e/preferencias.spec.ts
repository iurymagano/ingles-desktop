import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type Page, _electron as electron, expect, test } from '@playwright/test';
import { type Sessao, abrirApp, ambienteDeTeste, lancamento, lerJsonDe, paginaDe } from './app';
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

async function abrirPrefs(s: Sessao): Promise<Page> {
  await s.app.evaluate(() => {
    (globalThis as unknown as { __ingles: { janelas: { abrirPreferencias(): void } } }).__ingles.janelas.abrirPreferencias();
  });
  return paginaDe(s.app, '/prefs/');
}

test('sem conta: o chat convida a entrar, sem oferecer chave própria, e a voz online guarda a chave só como "configurada"', async () => {
  // Sem INGLES_TUTOR=falso e sem login: o chat não deixa escrever e só oferece entrar.
  const s = await abrirApp({ INGLES_TUTOR: '' });
  try {
    await expect(s.chat.getByRole('heading', { name: 'Entre para usar o tutor.' })).toBeVisible();
    await expect(s.chat.getByLabel('Frase para traduzir e explicar')).toBeDisabled();
    await expect(s.chat.getByRole('button', { name: 'Entrar' }).first()).toBeVisible();
    await expect(s.chat.getByText(/chave/i)).toHaveCount(0);

    const prefs = await abrirPrefs(s);
    const campo = prefs.getByLabel('Chave da voz online');
    await expect(campo).toHaveAttribute('type', 'password');
    await expect(prefs.locator('.campo', { has: campo }).locator('.selo')).toHaveText('não configurada');

    await campo.fill(CHAVE_DE_TESTE);
    await prefs.locator('.campo', { has: campo }).getByRole('button', { name: 'Salvar' }).click();
    await expect(prefs.locator('.campo', { has: campo }).locator('.selo')).toHaveText('configurada');
    // O campo esvazia na hora e a tela nunca mostra o valor.
    await expect(campo).toHaveValue('');
    expect(await prefs.locator('body').innerText()).not.toContain(CHAVE_DE_TESTE);

    // A API que a tela enxerga devolve só "configurada", nunca a chave.
    const publica = await prefs.evaluate(() => (globalThis as unknown as { ingles: { config: { obter(): Promise<unknown> } } }).ingles.config.obter());
    expect(JSON.stringify(publica)).not.toContain(CHAVE_DE_TESTE);
    expect(publica).toMatchObject({ fishChave: 'configurada', fishChaveOrigem: 'preferencias' });

    await prefs.locator('.campo', { has: campo }).getByRole('button', { name: 'Remover' }).click();
    await expect(prefs.locator('.campo', { has: campo }).locator('.selo')).toHaveText('não configurada');
  } finally {
    await s.encerrar();
  }
});

test('chave da voz online vinda da variável de ambiente: diz a origem e não oferece "Remover"', async () => {
  const s = await abrirApp({ FISH_API_KEY: CHAVE_DE_TESTE });
  try {
    const prefs = await abrirPrefs(s);
    const campoFish = prefs.locator('.campo', { has: prefs.getByLabel('Chave da voz online') });
    await expect(campoFish.locator('.selo')).toHaveText('configurada pela variável de ambiente');
    await expect(campoFish.getByRole('button', { name: 'Remover' })).toBeHidden();
    // O identificador da voz (sem variável) continua "não configurada".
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
    const prefs = await abrirPrefs(s);
    const campo = prefs.getByLabel('Chave da voz online');
    await campo.fill(CHAVE_DE_TESTE);
    await prefs.locator('.campo', { has: campo }).getByRole('button', { name: 'Salvar' }).click();
    await expect(prefs.locator('.campo', { has: campo }).locator('.selo')).toHaveText('configurada');
    const disco = textoDoDisco(s.dados);
    expect(disco).not.toContain(CHAVE_DE_TESTE);
  } finally {
    await s.encerrar();
  }
});

test('sem cofre de senhas (Linux sem keyring): avisa, não deixa salvar e recomenda as variáveis da voz online', async () => {
  const s = await abrirApp({ INGLES_COFRE: 'indisponivel' });
  try {
    const prefs = await abrirPrefs(s);
    const aviso = prefs.getByRole('alert');
    await expect(aviso).toContainText('Este computador não tem um cofre de senhas');
    await expect(aviso).not.toContainText('ANTHROPIC_API_KEY');
    await expect(prefs.getByLabel('Chave da voz online')).toBeDisabled();
    await expect(prefs.getByRole('button', { name: 'Salvar' }).first()).toBeDisabled();
  } finally {
    await s.encerrar();
  }
});

test('o app não tem mais chave própria da Anthropic: nem campo, nem modelo, nem IPC para isso', async () => {
  // Uma ANTHROPIC_API_KEY no ambiente também não muda nada: o app nem a lê.
  const s = await abrirApp({ ANTHROPIC_API_KEY: CHAVE_DE_TESTE, AI_MODEL: 'claude-opus-5-5' });
  try {
    const prefs = await abrirPrefs(s);
    await expect(prefs.getByRole('heading', { name: 'Conta' })).toBeVisible();
    // Interface: nenhum campo, rótulo ou bloco de chave da Anthropic ou de modelo.
    await expect(prefs.getByLabel('Chave da API do Claude')).toHaveCount(0);
    await expect(prefs.getByLabel('Modelo')).toHaveCount(0);
    await expect(prefs.locator('#seg-claude')).toHaveCount(0);
    await expect(prefs.locator('#modelo')).toHaveCount(0);
    await expect(prefs.getByRole('heading', { name: /chave da anthropic/i })).toHaveCount(0);
    const texto = await prefs.locator('body').innerText();
    expect(texto).not.toMatch(/anthropic|ANTHROPIC_API_KEY|AI_MODEL/i);
    expect(texto).not.toContain(CHAVE_DE_TESTE);
    // Os únicos campos de segredo que sobram são os da voz online.
    expect(await prefs.locator('input[type="password"]').evaluateAll((els) => els.map((e) => e.id))).toEqual(['seg-fishChave', 'seg-fishVoiceId']);

    // IPC: a visão pública não tem chave nem modelo, e guardar ou apagar a chave do tutor é recusado.
    const resultado = await prefs.evaluate(async (valor) => {
      type Api = {
        config: {
          obter(): Promise<Record<string, unknown>>;
          salvar(p: unknown): Promise<unknown>;
          salvarSegredo(campo: string, valor: string): Promise<unknown>;
          removerSegredo(campo: string): Promise<unknown>;
        };
      };
      const api = (globalThis as unknown as { ingles: Api }).ingles;
      const recusa = (p: Promise<unknown>) => p.then(() => 'aceitou', () => 'recusou');
      return {
        publica: Object.keys(await api.config.obter()),
        salvarChave: await recusa(api.config.salvarSegredo('claude', valor)),
        removerChave: await recusa(api.config.removerSegredo('claude')),
        salvarModelo: await recusa(api.config.salvar({ modelo: 'claude-opus-5-5' })),
      };
    }, CHAVE_DE_TESTE);
    expect(resultado.salvarChave).toBe('recusou');
    expect(resultado.removerChave).toBe('recusou');
    expect(resultado.salvarModelo).toBe('recusou');
    expect(resultado.publica.filter((k) => /claude|anthropic|modelo/i.test(k))).toEqual([]);
    expect(textoDoDisco(s.dados)).not.toContain(CHAVE_DE_TESTE);
  } finally {
    await s.encerrar();
  }
});

test('a chave antiga que ficou no cofre é apagada ao abrir, uma vez, e o resto dos segredos fica', async () => {
  const dados = mkdtempSync(join(tmpdir(), 'ingles-e2e-'));
  // O cofre falso (INGLES_COFRE=falso) cifra com este prefixo; é só o formato do teste, não uma chave de verdade.
  const cifrado = (t: string) => Buffer.from(`teste:${t}`, 'utf8').toString('base64');
  const guardado = { claude: cifrado(CHAVE_DE_TESTE), fishChave: cifrado('voz-que-fica') };
  writeFileSync(join(dados, 'segredos.json'), JSON.stringify(guardado));
  const app = await electron.launch({ ...lancamento(), env: ambienteDeTeste(dados) });
  try {
    const chat = await paginaDe(app, '/chat/');
    await chat.waitForSelector('#aba-chat');
    const depois = lerJsonDe(dados, 'segredos.json') as Record<string, string>;
    expect(depois).not.toHaveProperty('claude');
    expect(depois.fishChave).toBe(guardado.fishChave);
    expect(readFileSync(join(dados, 'segredos.json'), 'utf8')).not.toContain(guardado.claude);
    const publica = await chat.evaluate(() => (globalThis as unknown as { ingles: { config: { obter(): Promise<unknown> } } }).ingles.config.obter());
    expect(publica).toMatchObject({ fishChave: 'configurada' });
  } finally {
    await app.close().catch(() => undefined);
    rmSync(dados, { recursive: true, force: true });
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
