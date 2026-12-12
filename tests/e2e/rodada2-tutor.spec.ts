import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type Page, expect, test } from '@playwright/test';
import { type Sessao, abrirApp, lerJsonDe } from './app';

/** Com INGLES_PRINTS=<pasta>, guarda um print de cada tela nova (uso manual, não afeta os testes). */
async function print(p: Page, nome: string): Promise<void> {
  const pasta = process.env.INGLES_PRINTS;
  if (!pasta) return;
  mkdirSync(pasta, { recursive: true });
  await p.waitForTimeout(300);
  await p.screenshot({ path: join(pasta, `${nome}.png`) });
}

let s: Sessao;
test.beforeEach(async () => {
  s = await abrirApp();
});
test.afterEach(async () => {
  await s.encerrar();
});

test.describe('Conversa', () => {
  test('escolhe o tema, o parceiro abre a conversa e a pessoa responde com erro: card "Mais natural"', async () => {
    await s.chat.getByRole('tab', { name: 'Conversa' }).click();
    const conversa = s.chat.locator('#aba-conversa');
    await expect(conversa.getByRole('heading', { name: 'Sobre o que vamos conversar?' })).toBeVisible();
    await expect(conversa.locator('.tema-cartao')).toHaveCount(4);
    await print(s.chat, 'conversa-inicio');

    await conversa.getByRole('radio', { name: /Trabalho/ }).click();
    await conversa.getByRole('button', { name: 'Começar conversa' }).click();
    await expect(conversa.locator('.bolha-parceiro')).toHaveCount(1);
    await expect(conversa.getByRole('button', { name: 'Ouvir a fala do parceiro' })).toBeVisible();

    // "ver tradução" fica recolhido até pedir.
    const trad = conversa.locator('.trad').first();
    await expect(trad).toBeHidden();
    await conversa.getByRole('button', { name: 'ver tradução' }).first().click();
    await expect(trad).toBeVisible();

    const caixa = conversa.getByLabel('Sua mensagem na conversa');
    await caixa.fill('I am working here since two years.');
    await caixa.press('Enter');
    await expect(conversa.locator('.bolha-aluno')).toHaveText('I am working here since two years.');
    const cartao = conversa.locator('[data-cartao="correcao"]');
    await expect(cartao).toContainText('Mais natural');
    await expect(cartao).toContainText("I've been working here for two years.");
    await expect(cartao.getByRole('button', { name: 'Ouvir a frase corrigida' })).toBeVisible();
    await expect(conversa.locator('.bolha-parceiro')).toHaveCount(2);
    await print(s.chat, 'conversa');
  });

  test('pergunta em português: card "Ajuda" com a frase, os trechos e áudio; os trechos entram nas palavras', async () => {
    await s.chat.getByRole('tab', { name: 'Conversa' }).click();
    const conversa = s.chat.locator('#aba-conversa');
    await conversa.getByRole('button', { name: 'Começar conversa' }).click();
    await expect(conversa.locator('.bolha-parceiro')).toHaveCount(1);

    const caixa = conversa.getByLabel('Sua mensagem na conversa');
    await caixa.fill('Como eu digo que estou cansado?');
    await caixa.press('Enter');
    const ajuda = conversa.locator('[data-cartao="ajuda"]');
    await expect(ajuda).toContainText('Ajuda');
    await expect(ajuda).toContainText("I'm tired.");
    await expect(ajuda.locator('.part').first()).toBeVisible();
    await expect(ajuda.getByRole('button', { name: /^Ouvir: / }).first()).toBeVisible();
    // Ordem: o que a pessoa escreveu, o card e só então a fala do parceiro.
    const ordem = await conversa.locator('.feed').evaluate((feed) =>
      [...feed.querySelectorAll('.bolha-aluno, [data-cartao], .bolha-parceiro')].map((n) =>
        n.matches('.bolha-aluno') ? 'aluno' : n.matches('[data-cartao]') ? 'cartao' : 'parceiro',
      ),
    );
    expect(ordem).toEqual(['parceiro', 'aluno', 'cartao', 'parceiro']);

    // Os trechos da ajuda ficaram salvos sozinhos, com a pergunta da pessoa como origem.
    const arquivo = lerJsonDe(s.dados, 'palavras.json') as { itens: Array<{ termo: string; fraseOrigem: string }> };
    expect(arquivo.itens.length).toBeGreaterThan(0);
    expect(arquivo.itens.every((i) => i.fraseOrigem === 'Como eu digo que estou cansado?')).toBe(true);
    await print(s.chat, 'conversa-ajuda');
  });

  test('erro de rede deixa tentar de novo e "Nova conversa" zera tudo e volta à escolha do tema', async () => {
    await s.chat.getByRole('tab', { name: 'Conversa' }).click();
    const conversa = s.chat.locator('#aba-conversa');
    await conversa.getByRole('button', { name: 'Começar conversa' }).click();
    const caixa = conversa.getByLabel('Sua mensagem na conversa');

    await caixa.fill('!erro-rede');
    await caixa.press('Enter');
    await expect(conversa.getByRole('alert')).toBeVisible();
    await expect(conversa.getByRole('button', { name: 'Tentar de novo' })).toBeVisible();

    await conversa.getByRole('button', { name: 'Nova conversa' }).click();
    await expect(conversa.getByRole('heading', { name: 'Sobre o que vamos conversar?' })).toBeVisible();
    await expect(conversa.locator('.bolha-aluno, .bolha-parceiro')).toHaveCount(0);

    await conversa.getByRole('radio', { name: /Viagem/ }).click();
    await conversa.getByRole('button', { name: 'Começar conversa' }).click();
    await expect(conversa.locator('.bolha-parceiro')).toHaveCount(1);
    await expect(conversa.locator('.chip-tema.on')).toHaveText('Viagem');
  });
});

test.describe('Palavras salvas sozinhas', () => {
  test('trecho explicado entra nas palavras, com ponto laranja e aviso; a preferência desliga', async () => {
    const caixa = s.chat.getByLabel('Frase para traduzir e explicar');
    await caixa.fill('nice to meet you');
    await caixa.press('Enter');
    await expect(s.chat.locator('.ans .part')).toHaveCount(2);

    await s.chat.getByRole('tab', { name: 'Palavras' }).click();
    await expect(s.chat.locator('.w')).toHaveCount(2);
    await expect(s.chat.locator('.ponto-novo')).toHaveCount(2);
    await expect(s.chat.getByRole('status').filter({ hasText: '2 palavras · 2 novas hoje' })).toBeVisible();
    await expect(s.chat.getByText('Salva automaticamente cada trecho explicado')).toBeVisible();
    await print(s.chat, 'palavras-auto');

    // Desliga a preferência: a próxima explicação não salva nada e o aviso some.
    await s.chat.evaluate('window.ingles.config.salvar({ palavrasAuto: false })');
    await expect(s.chat.getByText('Salva automaticamente cada trecho explicado')).toBeHidden();
    await s.chat.getByRole('tab', { name: 'Chat' }).click();
    await caixa.fill('Como eu peço a conta no restaurante?');
    await caixa.press('Enter');
    await expect(s.chat.getByRole('button', { name: 'Salvar nas palavras: the check', exact: true })).toBeVisible();
    await s.chat.getByRole('tab', { name: 'Palavras' }).click();
    await expect(s.chat.locator('.w')).toHaveCount(2);
  });

  test('o marcador tira e põe de volta, e a mesma palavra não duplica (maiúscula e espaços não importam)', async () => {
    const caixa = s.chat.getByLabel('Frase para traduzir e explicar');
    await caixa.fill('nice to meet you');
    await caixa.press('Enter');
    await expect(s.chat.getByRole('button', { name: 'Tirar das palavras salvas: Nice', exact: true })).toBeVisible();
    await caixa.fill('  NICE   to meet you ');
    await caixa.press('Enter');
    await expect(s.chat.locator('.ans')).toHaveCount(2);
    await s.chat.getByRole('tab', { name: 'Palavras' }).click();
    await expect(s.chat.locator('.w')).toHaveCount(2);
  });
});

test.describe('Dicas de pronúncia', () => {
  test('o trecho mostra a sílaba forte em maiúsculas e a dica para quem fala português', async () => {
    const caixa = s.chat.getByLabel('Frase para traduzir e explicar');
    await caixa.fill('nice to meet you');
    await caixa.press('Enter');
    const linha = s.chat.locator('.ans .part').filter({ hasText: 'to meet you' });
    await expect(linha.locator('.pron')).toHaveText('to MEET you');
    await expect(linha.locator('.dica-br')).toContainText('dica:');
    await print(s.chat, 'dicas-pronuncia');
  });
});

test.describe('Corrigir meu texto', () => {
  test('troca o modo, mostra o texto corrigido com as mudanças e copia', async () => {
    const chip = s.chat.getByRole('radio', { name: 'Corrigir texto' });
    await expect(s.chat.getByRole('radio', { name: 'Explicar' })).toHaveAttribute('aria-checked', 'true');
    await chip.click();
    await expect(chip).toHaveAttribute('aria-checked', 'true');

    const caixa = s.chat.getByLabel('Texto para corrigir');
    await expect(caixa).toHaveAttribute('placeholder', /texto em inglês/);
    await caixa.fill('I go to school yesterday');
    await caixa.press('Enter');

    await expect(s.chat.locator('.me')).toContainText('I go to school yesterday');
    await expect(s.chat.locator('.corrigido')).toHaveText('I went to school yesterday.');
    await expect(s.chat.locator('mark.novo')).toHaveText('went');
    const mudanca = s.chat.locator('.mudanca');
    await expect(mudanca.locator('del')).toHaveText('go');
    await expect(mudanca.locator('ins')).toHaveText('went');
    await expect(mudanca).toContainText('passado');
    await print(s.chat, 'corrigir-texto');

    await s.chat.getByRole('button', { name: 'Copiar texto corrigido' }).click();
    await expect(s.chat.getByRole('button', { name: 'Copiado' })).toBeVisible();
    const copiado = await s.app.evaluate(({ clipboard }) => clipboard.readText());
    expect(copiado).toBe('I went to school yesterday.');
  });

  test('texto que já está certo volta sem mudanças', async () => {
    await s.chat.getByRole('radio', { name: 'Corrigir texto' }).click();
    const caixa = s.chat.getByLabel('Texto para corrigir');
    await caixa.fill('I am happy to be here.');
    await caixa.press('Enter');
    await expect(s.chat.getByText('Seu texto já está natural')).toBeVisible();
    await expect(s.chat.locator('.mudanca')).toHaveCount(0);
  });
});

test.describe('Revisão do dia', () => {
  let dir = '';
  let sessao: Sessao | undefined;
  test.afterEach(async () => {
    await sessao?.encerrar();
    sessao = undefined;
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  /** Abre o app com um palavras.json antigo (v1, sem dados de revisão) já na pasta. */
  async function abrirComPalavrasAntigas(): Promise<Sessao> {
    dir = mkdtempSync(join(tmpdir(), 'ingles-e2e-v1-'));
    const itens = [
      { id: 'a', termo: "I've been working here", traducao: 'eu trabalho aqui há', fraseOrigem: 'I am working here since two years.', criadoEm: '2026-01-02T10:00:00.000Z' },
      { id: 'b', termo: 'the check', traducao: 'a conta', fraseOrigem: 'Como eu peço a conta?', criadoEm: '2026-01-03T10:00:00.000Z' },
      { id: 'c', termo: 'tired', traducao: 'cansado', fraseOrigem: 'Como eu digo cansado?', criadoEm: '2026-01-04T10:00:00.000Z' },
    ];
    writeFileSync(join(dir, 'palavras.json'), JSON.stringify({ versao: 1, itens }), 'utf8');
    // O app abre com o tutor falso e escreve em dir (INGLES_USERDATA vence o padrão de abrirApp).
    return abrirApp({ INGLES_USERDATA: dir });
  }

  test('migra o arquivo antigo sem perder nada e revisa as palavras do dia até a tela final', async () => {
    sessao = await abrirComPalavrasAntigas();
    const chat = sessao.chat;

    // Migração: as três palavras seguem lá e o arquivo antigo foi guardado como cópia.
    await chat.getByRole('tab', { name: 'Palavras' }).click();
    await expect(chat.locator('.w')).toHaveCount(3);
    expect(readdirSync(dir)).toContain('palavras.v1.json');
    const novo = lerJsonDe(dir, 'palavras.json') as { versao: number; itens: Array<{ termo: string; revisao: unknown }> };
    expect(novo.versao).toBeGreaterThan(1);
    expect(novo.itens.map((i) => i.termo).sort()).toEqual(["I've been working here", 'the check', 'tired']);
    expect(novo.itens.every((i) => i.revisao !== undefined)).toBe(true);

    // Faixa do topo: 3 palavras para revisar hoje.
    await expect(chat.getByText('3 palavras para revisar hoje')).toBeVisible();
    await print(chat, 'palavras-revisar');
    await chat.getByRole('button', { name: 'Revisar (3)' }).click();

    await expect(chat.getByText('1 de 3')).toBeVisible();
    await expect(chat.getByText('Lembra o que significa?')).toBeVisible();
    await print(chat, 'revisao');
    // A tradução só aparece quando pede; antes disso os botões de resposta não existem.
    await expect(chat.getByRole('button', { name: 'Sabia' })).toHaveCount(0);
    await chat.getByRole('button', { name: 'Mostrar tradução' }).click();
    await expect(chat.locator('.rev-trad')).toBeVisible();
    await expect(chat.getByRole('button', { name: /Errei/ })).toContainText('hoje de novo');
    await print(chat, 'revisao-traducao');
    await chat.getByRole('button', { name: /Sabia/ }).click();

    await expect(chat.getByText('2 de 3')).toBeVisible();
    await expect(chat.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '67');
    expect(await chat.locator('.rev-barra-i').evaluate((n) => n.getBoundingClientRect().width / (n.parentElement?.getBoundingClientRect().width ?? 1))).toBeCloseTo(0.67, 1);
    await chat.getByRole('button', { name: 'Mostrar tradução' }).click();
    await chat.getByRole('button', { name: /Errei/ }).click();

    await expect(chat.getByText('3 de 3')).toBeVisible();
    await chat.getByRole('button', { name: 'Mostrar tradução' }).click();
    await chat.getByRole('button', { name: /Difícil/ }).click();

    // Tela final: acertos = sabia + difícil, e a próxima revisão aparece.
    await expect(chat.getByRole('heading', { name: /Revisão concluída/ })).toBeVisible();
    await expect(chat.locator('.rev-nota b')).toHaveText('2');
    await expect(chat.locator('.rev-tile.sabia b')).toHaveText('1');
    await expect(chat.locator('.rev-tile.dificil b')).toHaveText('1');
    await expect(chat.locator('.rev-tile.errei b')).toHaveText('1');
    await expect(chat.getByText(/Próxima revisão:/)).toBeVisible();
    await print(chat, 'revisao-fim');

    // As respostas ficaram no disco, junto das palavras.
    const depois = lerJsonDe(dir, 'palavras.json') as { itens: Array<{ id: string; revisao: { proxima: string } }> };
    expect(depois.itens).toHaveLength(3);

    // Errei volta hoje: dá para rever só essa agora.
    await chat.getByRole('button', { name: 'Rever a que errei agora' }).click();
    await expect(chat.getByText('1 de 1')).toBeVisible();
    await chat.getByRole('button', { name: 'Mostrar tradução' }).click();
    await chat.getByRole('button', { name: /Sabia/ }).click();
    await chat.getByRole('button', { name: 'Voltar às palavras' }).click();
    await expect(chat.locator('.w')).toHaveCount(3);
    await expect(chat.getByText('Nada para revisar hoje')).toBeVisible();
  });
});
