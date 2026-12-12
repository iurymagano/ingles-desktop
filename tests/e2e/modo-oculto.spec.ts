import { expect, test } from '@playwright/test';
import { type Ganchos, type Sessao, abrirApp, esperarBolinhaVisivel, paginaDe } from './app';

/**
 * Os testes não podem aparecer na tela nem roubar o foco de quem está usando o computador: o modo oculto
 * (INGLES_TESTE_OCULTO=1, o padrão do abrirApp e do playwright.config) deixa as janelas fora da tela,
 * sem foco, sem ficar por cima e sem ícone na bandeja, mas ainda "visíveis" para o Chromium (prints funcionam).
 */

interface Resumo {
  nome: string;
  visivel: boolean;
  noTopoReal: boolean;
  focavel: boolean;
  focada: boolean;
  x: number;
  y: number;
  pixelsDiferentes: number;
}

let s: Sessao;
test.beforeEach(async () => {
  s = await abrirApp();
});
test.afterEach(async () => {
  await s.encerrar();
});

/** Cada janela do app: onde está de verdade, se pode receber foco e se o conteúdo foi pintado (não é tudo da mesma cor). */
async function resumoDasJanelas(sessao: Sessao): Promise<Resumo[]> {
  return sessao.app.evaluate(async ({ BrowserWindow }) => {
    const lista: Resumo[] = [];
    for (const w of BrowserWindow.getAllWindows()) {
      const imagem = await w.webContents.capturePage();
      const bits = imagem.toBitmap();
      const cores = new Set<number>();
      for (let i = 0; i + 3 < bits.length && cores.size < 50; i += 4 * 97) {
        cores.add(((bits[i] ?? 0) << 16) | ((bits[i + 1] ?? 0) << 8) | (bits[i + 2] ?? 0));
      }
      const b = w.getBounds();
      lista.push({
        nome: w.webContents.getURL().split('/').slice(-2, -1)[0] ?? '?',
        visivel: w.isVisible(),
        noTopoReal: w.isAlwaysOnTop(),
        focavel: w.isFocusable(),
        focada: w.isFocused(),
        x: b.x,
        y: b.y,
        pixelsDiferentes: cores.size,
      });
    }
    return lista;
  });
}

function confereOculta(j: Resumo): void {
  expect(j.visivel, `${j.nome} visível para o Chromium`).toBe(true);
  expect(j.x, `${j.nome} fora da tela (x)`).toBeLessThanOrEqual(-10_000);
  expect(j.y, `${j.nome} fora da tela (y)`).toBeLessThanOrEqual(-10_000);
  expect(j.noTopoReal, `${j.nome} sem sempre-no-topo`).toBe(false);
  expect(j.focavel, `${j.nome} sem foco`).toBe(false);
  expect(j.focada, `${j.nome} não focada`).toBe(false);
  // O conteúdo foi pintado de verdade (um print preto/vazio teria uma cor só).
  expect(j.pixelsDiferentes, `${j.nome} pintada`).toBeGreaterThan(3);
}

test('o chat abre fora da tela, sem foco, sem ficar por cima e sem ícone na bandeja, e mesmo assim é pintado', async () => {
  const chat = (await resumoDasJanelas(s)).find((j) => j.nome === 'chat');
  expect(chat).toBeDefined();
  confereOculta(chat as Resumo);

  const info = await s.app.evaluate(({ app }) => {
    const g = (globalThis as unknown as { __ingles: Ganchos }).__ingles;
    return {
      icone: g.bandeja.temIconeNaTela(),
      // O app continua achando que o chat está "sempre no topo" (é o padrão); só a janela real é que não fica.
      pediuNoTopo: g.janelas.noTopoDe(g.janelas.janelaChat as Electron.BrowserWindow),
      dock: process.platform === 'darwin' ? (app.dock?.isVisible() ?? false) : false,
    };
  });
  expect(info.icone).toBe(false);
  expect(info.pediuNoTopo).toBe(true);
  expect(info.dock).toBe(false);

  // O print do Playwright continua com conteúdo.
  const png = await s.chat.screenshot();
  expect(png.length).toBeGreaterThan(20_000);
});

test('a bolinha e as Preferências também nascem fora da tela e sem foco', async () => {
  await s.chat.getByRole('button', { name: 'Minimizar para a bolinha' }).click();
  await paginaDe(s.app, '/orbe/');
  await esperarBolinhaVisivel(s.app);
  await s.app.evaluate(() => (globalThis as unknown as { __ingles: Ganchos }).__ingles.janelas.abrirPreferencias());
  const prefs = await paginaDe(s.app, '/prefs/');
  await prefs.waitForSelector('h1');

  const janelas = await resumoDasJanelas(s);
  for (const nome of ['orbe', 'prefs']) {
    const j = janelas.find((x) => x.nome === nome);
    expect(j, nome).toBeDefined();
    confereOculta(j as Resumo);
  }
  // A janela escondida (o chat, agora recolhido) não vira visível por causa do modo oculto.
  expect(janelas.find((j) => j.nome === 'chat')?.visivel).toBe(false);

  // A posição "de verdade" da bolinha segue sendo a do canto da tela (é o que o app lembra e conta).
  const orbe = await s.app.evaluate(({ screen }) => {
    const g = (globalThis as unknown as { __ingles: Ganchos }).__ingles;
    const o = g.janelas.janelaOrbe as Electron.BrowserWindow;
    return { logica: g.janelas.limites(o), area: screen.getPrimaryDisplay().workArea };
  });
  expect(orbe.logica.x).toBe(orbe.area.x + orbe.area.width - 56 - 16);
  expect(orbe.logica.y).toBe(orbe.area.y + orbe.area.height - 56 - 16);
});
