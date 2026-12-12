import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type Locator, type Page, expect, test } from '@playwright/test';
import type { Janelas } from '../../src/main/janelas';
import { atalhoPadrao } from '../../src/shared/atalho';
import type { RegistroDeTeste } from '../../src/main/atalho-global';
import { type Sessao, abrirApp } from './app';
import { print } from './prints';

// Os controles de áudio (microfone, repetir, velocidade) nas telas da rodada 2: trechos do chat,
// conversa, revisão e o atalho global com a aba Conversa aberta. Microfone e reconhecimento são os falsos.

const PADRAO = atalhoPadrao(process.platform);
const CONTA = 'Como eu peço a conta no restaurante?';

interface Ganchos {
  fala: { definirTextoFalso(t: string): void };
  janelas: Janelas;
  atalho: { registro: RegistroDeTeste };
}
/** As funções passadas a `evaluate` rodam no main e não enxergam nada deste arquivo. */
type G = { __ingles: Ganchos };

let s: Sessao;
let extra: string | undefined;
test.beforeEach(async () => {
  s = await abrirApp({ INGLES_FALA: 'falsa' });
});
test.afterEach(async () => {
  await s.encerrar();
  if (extra) rmSync(extra, { recursive: true, force: true });
  extra = undefined;
});

const painel = (pagina: Page = s.chat) => pagina.getByRole('dialog', { name: 'Treino de pronúncia' });
const falar = (texto: string) => s.app.evaluate((_e, t) => (globalThis as unknown as G).__ingles.fala.definirTextoFalso(t), texto);

/** Abre o painel do microfone, grava ~1 s com o microfone falso e pede o resultado. */
async function gravarEVer(mic: Locator, texto: string): Promise<void> {
  await falar(texto);
  await mic.click();
  await expect(painel()).toBeVisible();
  await expect(painel().locator('.ms-tempo')).toHaveText('0:01', { timeout: 8000 });
  await painel().getByRole('button', { name: 'Parar e ver o resultado' }).click();
  await expect(painel().locator('.ms-nota')).toBeVisible();
}

async function perguntarConta(): Promise<void> {
  const caixa = s.chat.getByLabel('Frase para traduzir e explicar');
  await caixa.fill(CONTA);
  await caixa.press('Enter');
  await expect(s.chat.locator('.part')).toHaveCount(3);
}

async function comecarConversa(): Promise<Locator> {
  await s.chat.getByRole('tab', { name: 'Conversa' }).click();
  const conversa = s.chat.locator('#aba-conversa');
  await conversa.getByRole('button', { name: 'Começar conversa' }).click();
  await expect(conversa.locator('.bolha-parceiro')).toHaveCount(1);
  return conversa;
}

test.describe('chat: trechos', () => {
  test('cada trecho tem marcador, microfone, repetir e áudio, sem apertar o texto', async () => {
    await perguntarConta();
    for (const parte of await s.chat.locator('.part').all()) {
      await expect(parte.locator('.acts > button')).toHaveCount(4);
      await expect(parte.locator('.acts button.mc')).toHaveCount(1);
      await expect(parte.locator('.acts button.rp')).toHaveCount(1);
      await expect(parte.locator('.acts button.au')).toHaveCount(1);
      // O texto do trecho continua com espaço de sobra e os botões não saem da linha.
      const texto = await parte.locator('.part-t').boundingBox();
      const acoes = await parte.locator('.acts').boundingBox();
      const linha = await parte.boundingBox();
      expect(texto && texto.width).toBeGreaterThan(150);
      expect(acoes && linha && acoes.x + acoes.width <= linha.x + linha.width + 0.5).toBe(true);
    }
    await expect(s.chat.locator('.phrase button.mc')).toHaveCount(1);
    await print(s.chat, '1-chat-controles-no-trecho');
  });

  test('a dica do tutor fica no trecho e o resultado do microfone não repete o que ela diz', async () => {
    await perguntarConta();
    const trecho = s.chat.locator('.part', { hasText: 'the check' });
    await expect(trecho.locator('.dica-br')).toContainText('No "th" de "the"');

    // Sem dica do tutor (exemplo): a tabela local explica o "th" de "the".
    await gravarEVer(s.chat.locator('.ex').first().locator('button.mc'), 'can we get de check please');
    await expect(painel().locator('.ms-chip.errada')).toHaveText([/the/]);
    await expect(painel().locator('.ms-dica b')).toHaveText(['the: ']);
    await s.chat.keyboard.press('Escape');
    await expect(painel()).toHaveCount(0);

    // No trecho com a dica do tutor sobre o "th": a mesma palavra errada, mas o conselho só aparece uma vez (na linha).
    await gravarEVer(trecho.locator('button.mc'), 'de check');
    await expect(painel().locator('.ms-chip.errada')).toHaveText([/the/]);
    await expect(painel().locator('.ms-dica')).toHaveCount(0);
    await expect(s.chat.getByText('a ponta da língua encosta nos dentes de cima')).toHaveCount(1);
    await s.chat.keyboard.press('Escape');

    // Na frase inteira vale o mesmo: as dicas dos trechos juntas cobrem o "the".
    await gravarEVer(s.chat.locator('.phrase button.mc'), 'could i have de check please');
    await expect(painel().locator('.ms-chip.errada')).toHaveText([/the/]);
    await expect(painel().locator('.ms-dica')).toHaveCount(0);
  });
});

/** Tipos mínimos do DOM: este projeto de teste não tem a lib "dom", e as funções de `evaluate` rodam na página. */
interface NoDom {
  parentElement: NoDom | null;
  scrollTop: number;
  scrollHeight: number;
  getBoundingClientRect(): { top: number; bottom: number };
}
type EstiloDom = { getComputedStyle(e: NoDom): { overflowY: string } };

test.describe('repetir no fim da lista', () => {
  test('a faixa do loop (contador e "Parar") aparece inteira na área rolável, sem ficar escondida embaixo', async () => {
    const caixa = s.chat.getByLabel('Frase para traduzir e explicar');
    await caixa.fill('Nice to meet you');
    await caixa.press('Enter');
    await expect(s.chat.locator('.ex')).toHaveCount(2);

    const ultimo = s.chat.locator('.ex').last();
    // Rola o chat até o fim: o último exemplo encosta no rodapé da área rolável.
    await ultimo.scrollIntoViewIfNeeded();
    await ultimo.evaluate((el) => {
      const estilo = globalThis as unknown as EstiloDom;
      let pai = (el as unknown as NoDom).parentElement;
      while (pai && !['auto', 'scroll'].includes(estilo.getComputedStyle(pai).overflowY)) pai = pai.parentElement;
      if (pai) pai.scrollTop = pai.scrollHeight;
    });
    await ultimo.locator('button.rp').click();
    const faixa = ultimo.locator('.loop');
    await expect(faixa).toBeVisible();

    await expect
      .poll(() =>
        faixa.evaluate((el) => {
          const estilo = globalThis as unknown as EstiloDom;
          let pai = (el as unknown as NoDom).parentElement;
          while (pai && !['auto', 'scroll'].includes(estilo.getComputedStyle(pai).overflowY)) pai = pai.parentElement;
          const area = pai?.getBoundingClientRect();
          const f = (el as unknown as NoDom).getBoundingClientRect();
          return area ? f.top >= area.top - 1 && f.bottom <= area.bottom + 1 : false;
        }),
      )
      .toBe(true);
    await faixa.getByRole('button', { name: 'Parar' }).click();
    await expect(faixa).toHaveCount(0);
  });
});

test.describe('conversa', () => {
  test('parceiro, "Mais natural" e "Ajuda" têm microfone, repetir e áudio; a velocidade está no cabeçalho', async () => {
    const conversa = await comecarConversa();
    const parceiro = conversa.locator('.bolha-parceiro').first();
    await expect(parceiro.locator('.acts button.mc')).toHaveCount(1);
    await expect(parceiro.locator('.acts button.rp')).toHaveCount(1);
    await expect(parceiro.locator('.acts button.au')).toHaveCount(1);

    const caixa = conversa.getByLabel('Sua mensagem na conversa');
    await caixa.fill('I am working here since two years.');
    await caixa.press('Enter');
    const natural = conversa.locator('[data-cartao="correcao"]');
    await expect(natural).toContainText("I've been working here for two years.");
    // Os termos que o tutor marca com ** na explicação saem em negrito (sem asteriscos na tela).
    await expect(natural.locator('.cartao-porque b')).toHaveText(['have been working', 'for', 'am working', 'since']);
    await expect(natural.locator('.cartao-porque')).not.toContainText('**');
    await expect(natural.locator('.acts button.mc')).toHaveCount(1);
    await expect(natural.locator('.acts button.rp')).toHaveCount(1);
    await expect(natural.locator('.acts button.au')).toHaveCount(1);

    await caixa.fill('Como eu digo que estou cansado?');
    await caixa.press('Enter');
    const ajuda = conversa.locator('[data-cartao="ajuda"]');
    await expect(ajuda).toContainText("I'm tired.");
    // A frase inteira e cada trecho, todos com os três controles.
    await expect(ajuda.locator('button.mc')).not.toHaveCount(0);
    expect(await ajuda.locator('button.mc').count()).toBe(await ajuda.locator('button.rp').count());
    expect(await ajuda.locator('button.mc').count()).toBe(await ajuda.locator('button.au').count());

    await natural.scrollIntoViewIfNeeded();
    await print(s.chat, '2b-conversa-mais-natural-controles');
    await ajuda.scrollIntoViewIfNeeded();
    await print(s.chat, '2c-conversa-ajuda-controles');

    // O treino abre na frase do cartão "Mais natural".
    await gravarEVer(natural.locator('button.mc'), "i've been working here for two year");
    await expect(painel().locator('.ms-chip')).toHaveCount(7);
    await expect(painel().locator('.ms-chip.errada')).toHaveText([/years/]);
    // O reconhecedor ouviu "year": a dica é sobre o "s" que sumiu, não sobre o "y".
    await expect(painel().locator('.ms-dica')).toContainText('"s" do final');
    await print(s.chat, '2-conversa-microfone-mais-natural');
    await s.chat.keyboard.press('Escape');
    await expect(painel()).toHaveCount(0);

    // Velocidade no cabeçalho da Conversa, ao lado de "Novo tema"; o popover é o mesmo do chat.
    const vel = conversa.locator('.conv-linha button.vel-btn');
    await expect(vel).toBeVisible();
    await vel.click();
    await expect(s.chat.getByRole('dialog', { name: /Velocidade/ })).toBeVisible();
    await expect(s.chat.getByRole('button', { name: 'Minimizar para a bolinha' })).toBeVisible();
    await print(s.chat, '4-cabecalho-minimizar-velocidade');
  });
});

test.describe('revisão', () => {
  test('o áudio da palavra tem repetir e microfone ao lado', async () => {
    extra = mkdtempSync(join(tmpdir(), 'ingles-e2e-rev-'));
    const itens = [
      { id: 'b', termo: 'the check', traducao: 'a conta', fraseOrigem: CONTA, criadoEm: '2026-01-03T10:00:00.000Z' },
      { id: 'c', termo: 'tired', traducao: 'cansado', fraseOrigem: 'Como eu digo cansado?', criadoEm: '2026-01-04T10:00:00.000Z' },
    ];
    writeFileSync(join(extra, 'palavras.json'), JSON.stringify({ versao: 1, itens }), 'utf8');
    await s.encerrar();
    s = await abrirApp({ INGLES_FALA: 'falsa', INGLES_USERDATA: extra });

    await s.chat.getByRole('tab', { name: 'Palavras' }).click();
    await s.chat.getByRole('button', { name: 'Revisar (2)' }).click();
    await expect(s.chat.getByText('1 de 2')).toBeVisible();
    const bloco = s.chat.locator('.rev-audio');
    await expect(bloco.locator('button')).toHaveCount(3);
    await expect(bloco.locator('button.mc')).toHaveCount(1);
    await expect(bloco.locator('button.rp')).toHaveCount(1);
    await expect(bloco.locator('button.au.grande')).toHaveCount(1);
    await print(s.chat, '3-revisao');

    // O treino é da palavra que está na tela.
    const termo = (await s.chat.locator('.rev-termo').textContent()) ?? '';
    await bloco.locator('button.mc').click();
    await expect(painel().locator('.ms-frase')).toHaveText(termo);
    await s.chat.keyboard.press('Escape');
    await expect(painel()).toHaveCount(0);
    // Responder continua funcionando.
    await s.chat.getByRole('button', { name: 'Mostrar tradução' }).click();
    await s.chat.getByRole('button', { name: /Sabia/ }).click();
    await expect(s.chat.getByText('2 de 2')).toBeVisible();
  });
});

test.describe('atalho global com a aba Conversa aberta', () => {
  const copiar = (texto: string) => s.app.evaluate(({ clipboard }, t) => clipboard.writeText(t), texto);
  const apertar = () => s.app.evaluate((_e, c) => (globalThis as unknown as G).__ingles.atalho.registro.disparar(c), PADRAO);

  test('volta para a aba Chat e explica o texto copiado', async () => {
    const conversa = await comecarConversa();
    await expect(conversa).toBeVisible();
    await copiar('nice to meet you');
    expect(await apertar()).toBe(true);

    await expect(s.chat.getByRole('tab', { name: 'Chat' })).toHaveAttribute('aria-selected', 'true');
    await expect(conversa).toBeHidden();
    await expect(s.chat.locator('#aba-chat')).toBeVisible();
    await expect(s.chat.locator('.me')).toHaveText('nice to meet you');
    await expect(s.chat.locator('.phrase b')).toHaveText('Nice to meet you.');
    // A conversa que estava aberta continua lá para quando voltar.
    await s.chat.getByRole('tab', { name: 'Conversa' }).click();
    await expect(conversa.locator('.bolha-parceiro')).toHaveCount(1);
  });

  test('fecha o painel do microfone que estava aberto e para o que estava tocando', async () => {
    const conversa = await comecarConversa();
    await falar('hello');
    await conversa.locator('.bolha-parceiro').first().locator('button.mc').click();
    await expect(painel()).toBeVisible();

    await copiar('nice to meet you');
    await apertar();
    await expect(painel()).toHaveCount(0);
    await expect(s.chat.locator('.me')).toHaveText('nice to meet you');
    await expect(s.chat.getByRole('tab', { name: 'Chat' })).toHaveAttribute('aria-selected', 'true');
    await expect(s.chat.locator('.janela')).toBeVisible();
  });
});
