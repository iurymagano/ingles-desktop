import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EstadoAtalho } from '../../src/shared/atalho';
import { CANAL } from '../../src/shared/canais';
import { AtalhoGlobal, criarRegistroDeTeste } from '../../src/main/atalho-global';
import { cofreDeTeste } from '../../src/main/cofre';
import { ConfigMain } from '../../src/main/config';
import { ExplicarCopiado, type JanelaDoChat } from '../../src/main/explicar';

function montar(opcoes: { plataforma?: string; wayland?: boolean } = {}) {
  const registro = criarRegistroDeTeste();
  const disparos = vi.fn();
  const salvos: string[] = [];
  const mudancas: Array<[EstadoAtalho, string | null]> = [];
  const atalho = new AtalhoGlobal({
    registro,
    plataforma: opcoes.plataforma ?? 'win32',
    wayland: opcoes.wayland ?? false,
    aoDisparar: disparos,
    salvar: (a) => salvos.push(a),
    aoMudar: (e, a) => mudancas.push([e, a]),
  });
  return { registro, atalho, disparos, salvos, mudancas };
}

describe('AtalhoGlobal: registro', () => {
  it('registra a combinação guardada e dispara quando ela é apertada', () => {
    const { registro, atalho, disparos, mudancas } = montar();
    atalho.iniciar('Control+Alt+E');
    expect(registro.registrados()).toEqual(['Control+Alt+E']);
    expect(atalho.registrado).toBe('Control+Alt+E');
    expect(atalho.situacao).toBe('ativo');
    expect(mudancas).toEqual([['ativo', 'Control+Alt+E']]);
    expect(registro.disparar('Control+Alt+E')).toBe(true);
    expect(disparos).toHaveBeenCalledTimes(1);
  });

  it('outro app já usa a combinação: fica em-uso, sem registrar, e avisa', () => {
    const { registro, atalho, mudancas } = montar();
    registro.ocupar('Control+Alt+E');
    atalho.iniciar('Control+Alt+E');
    expect(atalho.registrado).toBeNull();
    expect(atalho.situacao).toBe('em-uso');
    expect(registro.registrados()).toEqual([]);
    expect(mudancas).toEqual([['em-uso', null]]);
  });

  it('em sessão Wayland registra, mas avisa que o sistema pode ignorar', () => {
    const { atalho } = montar({ plataforma: 'linux', wayland: true });
    atalho.iniciar('Control+Alt+E');
    expect(atalho.registrado).toBe('Control+Alt+E');
    expect(atalho.situacao).toBe('wayland');
  });

  it('se o sistema lança um erro ao registrar, não derruba o app: conta como em uso e registra o erro', () => {
    const erros: unknown[] = [];
    const atalho = new AtalhoGlobal({
      registro: {
        register: () => {
          throw new Error('Accelerator inválido');
        },
        unregister: () => undefined,
      },
      plataforma: 'win32',
      wayland: false,
      aoDisparar: () => undefined,
      salvar: () => undefined,
      aoMudar: () => undefined,
      aoErro: (e) => erros.push(e),
    });
    atalho.iniciar('Control+Alt+E');
    expect(atalho.situacao).toBe('em-uso');
    expect(erros).toHaveLength(1);
  });

  it('parar solta a combinação (ao sair do app)', () => {
    const { registro, atalho } = montar();
    atalho.iniciar('Control+Alt+E');
    atalho.parar();
    expect(registro.registrados()).toEqual([]);
    expect(atalho.registrado).toBeNull();
  });
});

describe('AtalhoGlobal: trocar a combinação', () => {
  it('registra a nova, solta a antiga, guarda e avisa', () => {
    const { registro, atalho, salvos, mudancas } = montar();
    atalho.iniciar('Control+Alt+E');
    const r = atalho.definir('ctrl + shift + k');
    expect(r).toEqual({ ok: true, acelerador: 'Control+Shift+K' });
    expect(registro.registrados()).toEqual(['Control+Shift+K']);
    expect(salvos).toEqual(['Control+Shift+K']);
    expect(mudancas.at(-1)).toEqual(['ativo', 'Control+Shift+K']);
  });

  it('combinação inválida: mensagem de validação e nada muda', () => {
    const { registro, atalho, salvos } = montar();
    atalho.iniciar('Control+Alt+E');
    const r = atalho.definir('Ctrl+C');
    expect(r.ok).toBe(false);
    expect(r.ok ? '' : r.mensagem).toContain('pelo menos dois');
    expect(registro.registrados()).toEqual(['Control+Alt+E']);
    expect(salvos).toEqual([]);
  });

  it('outro app já usa a nova: recusa, avisa e a anterior continua valendo (e não é guardada)', () => {
    const { registro, atalho, salvos } = montar();
    atalho.iniciar('Control+Alt+E');
    registro.ocupar('Control+Alt+K');
    const r = atalho.definir('Ctrl+Alt+K');
    expect(r).toEqual({ ok: false, mensagem: 'Outro app já usa Ctrl+Alt+K. Escolha outra combinação.' });
    expect(registro.registrados()).toEqual(['Control+Alt+E']);
    expect(atalho.registrado).toBe('Control+Alt+E');
    expect(atalho.situacao).toBe('ativo');
    expect(salvos).toEqual([]);
  });

  it('o aviso no Mac usa os símbolos do Mac', () => {
    const { registro, atalho } = montar({ plataforma: 'darwin' });
    atalho.iniciar('Alt+Command+E');
    registro.ocupar('Alt+Command+K');
    const r = atalho.definir('⌥⌘K');
    expect(r.ok ? '' : r.mensagem).toBe('Outro app já usa ⌥⌘K. Escolha outra combinação.');
  });

  it('a mesma combinação que já está registrada não registra de novo', () => {
    const { atalho, salvos, mudancas } = montar();
    atalho.iniciar('Control+Alt+E');
    expect(atalho.definir('Ctrl+Alt+E')).toEqual({ ok: true, acelerador: 'Control+Alt+E' });
    expect(salvos).toEqual([]);
    expect(mudancas).toHaveLength(1);
  });

  it('depois de em-uso, escolher outra combinação livre passa a valer', () => {
    const { registro, atalho, salvos } = montar();
    registro.ocupar('Control+Alt+E');
    atalho.iniciar('Control+Alt+E');
    expect(atalho.situacao).toBe('em-uso');
    expect(atalho.definir('Ctrl+Alt+J').ok).toBe(true);
    expect(atalho.situacao).toBe('ativo');
    expect(registro.registrados()).toEqual(['Control+Alt+J']);
    expect(salvos).toEqual(['Control+Alt+J']);
  });

  it('em-uso e a pessoa tenta a mesma de novo depois de o outro app sair: registra', () => {
    const registro = criarRegistroDeTeste();
    const atalho = new AtalhoGlobal({
      registro: { register: (a, cb) => registro.register(a, cb), unregister: (a) => registro.unregister(a) },
      plataforma: 'win32',
      wayland: false,
      aoDisparar: () => undefined,
      salvar: () => undefined,
      aoMudar: () => undefined,
    });
    // um registro que recusa só na primeira vez
    let recusar = true;
    const original = registro.register;
    registro.register = (a, cb) => (recusar ? false : original(a, cb));
    atalho.iniciar('Control+Alt+E');
    expect(atalho.situacao).toBe('em-uso');
    recusar = false;
    expect(atalho.definir('Ctrl+Alt+E').ok).toBe(true);
    expect(atalho.situacao).toBe('ativo');
  });
});

describe('ExplicarCopiado', () => {
  function janela(pronta: boolean): JanelaDoChat & { enviados: Array<[string, string]> } {
    const enviados: Array<[string, string]> = [];
    return { pronta: () => pronta, enviar: (c, t) => enviados.push([c, t]), enviados };
  }

  it('chat já aberto: abre e manda o texto copiado (arrumado) na hora', async () => {
    const w = janela(true);
    const abrir = vi.fn();
    const e = new ExplicarCopiado({ abrirChat: abrir, janelaChat: () => w, lerAreaDeTransferencia: async () => '  I am\nreally   tired  ' });
    await e.disparar();
    expect(abrir).toHaveBeenCalledTimes(1);
    expect(w.enviados).toEqual([[CANAL.atalhoExplicar, 'I am really tired']]);
    expect(e.pegarPendente()).toBeNull();
  });

  it('chat que ainda não existia (ou está carregando): guarda para o chat buscar ao montar, uma vez só', async () => {
    const abrir = vi.fn();
    const e = new ExplicarCopiado({ abrirChat: abrir, janelaChat: () => null, lerAreaDeTransferencia: async () => 'nice to meet you' });
    await e.disparar();
    expect(abrir).toHaveBeenCalledTimes(1);
    expect(e.pegarPendente()).toBe('nice to meet you');
    expect(e.pegarPendente()).toBeNull();

    const carregando = janela(false);
    const e2 = new ExplicarCopiado({ abrirChat: abrir, janelaChat: () => carregando, lerAreaDeTransferencia: async () => 'see you soon' });
    await e2.disparar();
    expect(carregando.enviados).toEqual([]);
    expect(e2.pegarPendente()).toBe('see you soon');
  });

  it('sem texto copiado (vazio, só espaços ou falha na leitura) só abre o chat', async () => {
    for (const ler of [async () => '', async () => ' \n ', async () => Promise.reject(new Error('sem acesso'))]) {
      const w = janela(true);
      const abrir = vi.fn();
      const e = new ExplicarCopiado({ abrirChat: abrir, janelaChat: () => w, lerAreaDeTransferencia: ler });
      await e.disparar();
      expect(abrir).toHaveBeenCalledTimes(1);
      expect(w.enviados).toEqual([]);
      expect(e.pegarPendente()).toBeNull();
    }
  });

  it('texto grande é cortado no limite da caixa do chat', async () => {
    const w = janela(true);
    const e = new ExplicarCopiado({ abrirChat: () => undefined, janelaChat: () => w, lerAreaDeTransferencia: async () => 'palavra '.repeat(300) });
    await e.disparar();
    expect(w.enviados[0]?.[1].length).toBeLessThanOrEqual(500);
  });
});

describe('ConfigMain: atalho', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'ingles-atalho-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const nova = (plataforma: NodeJS.Platform) => new ConfigMain({ dir, cofre: cofreDeTeste(), env: {}, plataforma });

  it('sem nada guardado usa o padrão da plataforma (config antiga, sem o campo, continua valendo)', () => {
    expect(nova('darwin').publica()).toMatchObject({ atalho: 'Alt+Command+E', atalhoPadrao: 'Alt+Command+E', atalhoEstado: 'ativo' });
    expect(nova('win32').publica()).toMatchObject({ atalho: 'Control+Alt+E', atalhoPadrao: 'Control+Alt+E' });
  });

  it('guarda e relê; salvar outras preferências não mexe no atalho', () => {
    const c = nova('win32');
    c.salvarAtalho('Control+Shift+K');
    c.salvarPreferencias({ velocidade: 0.8 });
    expect(nova('win32').atalho).toBe('Control+Shift+K');
    const arquivo = JSON.parse(readFileSync(join(dir, 'preferencias.json'), 'utf8')) as Record<string, unknown>;
    expect(arquivo).toMatchObject({ versao: 1, atalho: 'Control+Shift+K', velocidade: 0.8 });
  });

  it('um valor inválido no arquivo volta ao padrão', () => {
    const c = nova('win32');
    c.salvarAtalho('qualquer coisa');
    expect(nova('win32').atalho).toBe('Control+Alt+E');
  });

  it('a visão pública mostra o estado do registro que o app informou', () => {
    const c = nova('linux');
    c.registrarEstadoAtalho('em-uso');
    expect(c.publica().atalhoEstado).toBe('em-uso');
    c.registrarEstadoAtalho('wayland');
    expect(c.publica().atalhoEstado).toBe('wayland');
  });
});
