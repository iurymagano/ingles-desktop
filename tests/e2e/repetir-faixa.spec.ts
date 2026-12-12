import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type Locator, expect, test } from '@playwright/test';
import { type Sessao, abrirApp } from './app';
import { print } from './prints';

// A faixa do "repetir" (barrinhas, contador, "Parar") tem que ficar numa linha só dela, abaixo do conteúdo e com a
// largura toda do cartão, em todo lugar onde o repetir existe, sem espremer o texto. Aqui se mede a geometria com
// a faixa aberta (antes só se conferia o contador, e a faixa quebrava a bolha do parceiro sem ninguém ver).
// A caixa de texto também: uma linha exata, sem barra de rolagem nem placeholder cortado.

const CONTA = 'Como eu peço a conta no restaurante?';

/** Tipos mínimos do DOM: este projeto de teste não tem a lib "dom", e as funções de `evaluate` rodam na página. */
interface Retangulo {
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
  height: number;
}
interface NoDom {
  scrollWidth: number;
  clientWidth: number;
  scrollHeight: number;
  clientHeight: number;
  offsetHeight: number;
  classList: { contains(c: string): boolean };
  closest(seletor: string): NoDom | null;
  querySelector(seletor: string): NoDom | null;
  getBoundingClientRect(): Retangulo;
}
type EstiloDom = { getComputedStyle(e: NoDom, pseudo?: string): { overflowY: string; whiteSpace: string } };

interface Medidas {
  anfitriao: Retangulo;
  cartao: Retangulo;
  texto: Retangulo | null;
  faixa: Retangulo;
  transborda: boolean;
}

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

interface Lugar {
  /** Nome do print (só com INGLES_PRINTS). */
  print: string;
  anfitriao: Locator;
  /** Seletor do texto da linha, dentro do anfitrião; sem ele só se confere a faixa. */
  texto?: string;
  /** Seletor (closest) do cartão que tem que conter a faixa; sem ele vale o próprio anfitrião. */
  cartao?: string;
  /** Fração mínima da largura do cartão que o texto precisa manter (o enunciado pede mais de 60%). */
  minTexto?: number;
}

/** Abre o repetir no lugar, mede, confere e fecha com "Parar". */
async function conferirFaixa(lugar: Lugar): Promise<void> {
  const { anfitriao } = lugar;
  await anfitriao.scrollIntoViewIfNeeded();
  const repetir = anfitriao.locator('button.rp');
  await expect(repetir).toHaveCount(1);
  const antes = lugar.texto ? await anfitriao.locator(lugar.texto).first().boundingBox() : null;
  await repetir.click();
  const faixa = anfitriao.locator('.loop');
  await expect(faixa).toBeVisible();
  await expect(faixa.getByRole('button', { name: 'Parar' })).toBeVisible();
  await expect(faixa.locator('.cnt')).toBeVisible();

  const m: Medidas = await anfitriao.evaluate(
    (el, [seletorTexto, seletorCartao]) => {
      const no = el as unknown as NoDom;
      const ret = (n: NoDom): Retangulo => {
        const b = n.getBoundingClientRect();
        return { left: b.left, right: b.right, top: b.top, bottom: b.bottom, width: b.width, height: b.height };
      };
      const texto = seletorTexto ? no.querySelector(seletorTexto) : null;
      const cartao = (seletorCartao ? no.closest(seletorCartao) : null) ?? no;
      const faixaEl = no.querySelector('.loop');
      if (!faixaEl) throw new Error('A faixa do loop não está dentro do anfitrião.');
      return {
        anfitriao: ret(no),
        cartao: ret(cartao),
        texto: texto ? ret(texto) : null,
        faixa: ret(faixaEl),
        transborda: no.scrollWidth > no.clientWidth + 1,
      };
    },
    [lugar.texto ?? '', lugar.cartao ?? ''],
  );

  // Dentro do cartão: nada vaza para fora dele nem estoura a linha.
  expect(m.faixa.left).toBeGreaterThanOrEqual(m.cartao.left - 1);
  expect(m.faixa.right).toBeLessThanOrEqual(m.cartao.right + 1);
  expect(m.faixa.bottom).toBeLessThanOrEqual(m.cartao.bottom + 1);
  expect(m.transborda).toBe(false);
  // Linha própria, com a largura do cartão (não só a do que sobra ao lado do texto nem a dos botões).
  expect(m.faixa.width).toBeGreaterThan(m.cartao.width * 0.8);
  if (m.texto) {
    // Abaixo do conteúdo, sem empurrar o texto: ele segue largo (antes ficava com uma letra por linha).
    expect(m.faixa.top).toBeGreaterThanOrEqual(m.texto.bottom - 1);
    expect(m.texto.width).toBeGreaterThan(m.cartao.width * (lugar.minTexto ?? 0.6));
    expect(m.texto.height).toBeLessThan(120);
    // E só perde a folga interna que a linha ganha ao ser destacada (18px), nunca o espaço para a faixa.
    expect(m.texto.width).toBeGreaterThanOrEqual((antes?.width ?? 0) - 20);
  }

  await print(s.chat, lugar.print);
  await faixa.getByRole('button', { name: 'Parar' }).click();
  await expect(faixa).toHaveCount(0);
  await expect(anfitriao).not.toHaveClass(/live/);
}

async function perguntar(frase: string): Promise<void> {
  const caixa = s.chat.getByLabel('Frase para traduzir e explicar');
  await caixa.fill(frase);
  await caixa.press('Enter');
}

async function comecarConversa(): Promise<Locator> {
  await s.chat.getByRole('tab', { name: 'Conversa' }).click();
  const conversa = s.chat.locator('#aba-conversa');
  await conversa.getByRole('button', { name: 'Começar conversa' }).click();
  await expect(conversa.locator('.bolha-parceiro')).toHaveCount(1);
  return conversa;
}

test.describe('faixa do repetir em linha própria', () => {
  test('chat: frase inteira, trecho e exemplo', async () => {
    await perguntar(CONTA);
    await expect(s.chat.locator('.part')).toHaveCount(3);
    await expect(s.chat.locator('.ex')).not.toHaveCount(0);

    await conferirFaixa({ print: 'repetir-chat-frase', anfitriao: s.chat.locator('.phrase'), texto: 'b' });
    await conferirFaixa({ print: 'repetir-chat-trecho', anfitriao: s.chat.locator('.part').first(), texto: '.part-t', minTexto: 0.5 });
    await conferirFaixa({ print: 'repetir-chat-exemplo', anfitriao: s.chat.locator('.ex').first(), texto: '.ex-t', minTexto: 0.5 });
  });

  test('conversa: fala do parceiro, "Mais natural" e "Ajuda"', async () => {
    const conversa = await comecarConversa();
    await conferirFaixa({
      print: 'repetir-conversa-parceiro',
      anfitriao: conversa.locator('.bolha-parceiro').first(),
      texto: 'span',
    });

    const caixa = conversa.getByLabel('Sua mensagem na conversa');
    await caixa.fill('I am working here since two years.');
    await caixa.press('Enter');
    const natural = conversa.locator('[data-cartao="correcao"]');
    await expect(natural).toContainText("I've been working here for two years.");
    await conferirFaixa({
      print: 'repetir-conversa-mais-natural',
      anfitriao: natural.locator('.cartao-frase'),
      texto: 'b',
      cartao: '.cartao',
    });

    await caixa.fill('Como eu digo que estou cansado?');
    await caixa.press('Enter');
    const ajuda = conversa.locator('[data-cartao="ajuda"]');
    await expect(ajuda).toContainText("I'm tired.");
    await conferirFaixa({
      print: 'repetir-conversa-ajuda',
      anfitriao: ajuda.locator('.cartao-frase'),
      texto: '.cartao-ajuda-t',
      cartao: '.cartao',
    });
    await conferirFaixa({
      print: 'repetir-conversa-ajuda-trecho',
      anfitriao: ajuda.locator('.part').first(),
      texto: '.part-t',
      minTexto: 0.5,
    });
  });

  test('revisão: a faixa fica abaixo dos botões, dentro do cartão da palavra', async () => {
    extra = mkdtempSync(join(tmpdir(), 'ingles-e2e-repetir-'));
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
    const botoes = s.chat.locator('.rev-audio');
    await conferirFaixa({ print: 'repetir-revisao', anfitriao: botoes, cartao: '.rev-cartao' });
  });
});

test.describe('caixa de texto: uma linha exata, sem barra de rolagem', () => {
  interface Caixa {
    altura: number;
    rola: boolean;
    overflowY: string;
    placeholderEspaco: string;
    centro: number;
    centroBotao: number;
  }

  /** Mede a caixa e o botão de enviar do mesmo formulário. */
  async function medirCaixa(caixa: Locator): Promise<Caixa> {
    return caixa.evaluate((el) => {
      const no = el as unknown as NoDom;
      const botao = no.closest('form')?.querySelector('.enviar');
      if (!botao) throw new Error('Botão enviar não achado.');
      const r = no.getBoundingClientRect();
      const b = botao.getBoundingClientRect();
      const estilo = (globalThis as unknown as EstiloDom).getComputedStyle(no);
      const placeholder = (globalThis as unknown as EstiloDom).getComputedStyle(no, '::placeholder');
      return {
        altura: no.offsetHeight,
        rola: no.scrollHeight > no.clientHeight,
        overflowY: estilo.overflowY,
        placeholderEspaco: placeholder.whiteSpace,
        centro: r.top + r.height / 2,
        centroBotao: b.top + b.height / 2,
      };
    });
  }

  async function conferirVazia(caixa: Locator, nome: string): Promise<void> {
    const m = await medirCaixa(caixa);
    // Uma linha só: 32px, a mesma altura do botão enviar, alinhada ao centro dele.
    expect(m.altura).toBe(32);
    expect(m.rola).toBe(false);
    expect(m.overflowY).toBe('hidden');
    expect(m.placeholderEspaco).toBe('nowrap');
    expect(Math.abs(m.centro - m.centroBotao)).toBeLessThanOrEqual(1);
    await print(s.chat, nome);
  }

  /** Cola linhas demais: cresce até 120px e só então rola; apagado, volta a uma linha sem barra. */
  async function conferirCrescimento(caixa: Locator): Promise<void> {
    await caixa.fill('linha 1\nlinha 2');
    const duas = await medirCaixa(caixa);
    expect(duas.altura).toBeGreaterThan(32);
    expect(duas.altura).toBeLessThan(120);
    expect(duas.overflowY).toBe('hidden');
    expect(duas.rola).toBe(false);

    await caixa.fill(Array.from({ length: 12 }, (_, i) => `linha ${i + 1}`).join('\n'));
    const muitas = await medirCaixa(caixa);
    expect(muitas.altura).toBe(120);
    expect(muitas.overflowY).toBe('auto');

    await caixa.fill('');
    const vazia = await medirCaixa(caixa);
    expect(vazia.altura).toBe(32);
    expect(vazia.overflowY).toBe('hidden');
    expect(vazia.rola).toBe(false);
  }

  test('chat: vazia nos dois modos e crescendo com o texto', async () => {
    const caixa = s.chat.getByLabel('Frase para traduzir e explicar');
    await expect(caixa).toHaveAttribute('placeholder', 'Digite uma frase em inglês ou português');
    await conferirVazia(caixa, 'caixa-chat-vazia');
    await conferirCrescimento(caixa);

    await s.chat.locator('[data-modo="corrigir"]').click();
    const corrigir = s.chat.getByLabel('Texto para corrigir');
    await expect(corrigir).toHaveAttribute('placeholder', /Cole aqui/);
    await conferirVazia(corrigir, 'caixa-chat-corrigir-vazia');
  });

  test('conversa: vazia e crescendo com o texto', async () => {
    const conversa = await comecarConversa();
    const caixa = conversa.getByLabel('Sua mensagem na conversa');
    await expect(caixa).toHaveAttribute('placeholder', 'Responda em inglês ou pergunte em português');
    await conferirVazia(caixa, 'caixa-conversa-vazia');
    await conferirCrescimento(caixa);
  });
});
