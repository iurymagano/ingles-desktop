import { createRequire } from 'node:module';
import { describe, expect, it, vi } from 'vitest';
import { MARCA_FALHA, MARCA_OK, type DependenciasFumaca, type PaginaFumaca, VERIFICACAO_DA_PAGINA, rodarFumaca } from '../../src/main/fumaca';

interface Script {
  candidatosDoBinario: (pasta: string, plataforma: string, arq: string) => string[];
  localizarBinario: (pasta: string, plataforma: string, arq: string, existe?: (c: string) => boolean) => string | null;
  ambienteDaFumaca: (base: Record<string, string | undefined>, dados: string, arquivo: string) => Record<string, string | undefined>;
  argumentosDoApp: (plataforma: string) => string[];
  avaliar: (r: { codigo: number | null; texto: string; estourou: boolean }) => { ok: boolean; motivo: string };
}
const script = createRequire(import.meta.url)('../../scripts/fumaca.cjs') as Script;

function montar(over: Partial<DependenciasFumaca> = {}) {
  const linhas: string[] = [];
  const sair = vi.fn();
  let relogio = 0;
  const d: DependenciasFumaca = {
    pagina: () => ({ carregando: () => false, executar: async () => true }),
    carregarNativos: async () => undefined,
    escrever: (l) => linhas.push(l),
    sair,
    agora: () => relogio,
    esperar: async (ms) => {
      relogio += ms;
    },
    ...over,
  };
  return { d, linhas, sair };
}

describe('rodarFumaca (dentro do app)', () => {
  it('chat pronto e módulos nativos abrindo: escreve FUMACA_OK e sai com 0', async () => {
    const { d, linhas, sair } = montar();
    expect(await rodarFumaca(d)).toBe(true);
    expect(linhas).toEqual([MARCA_OK]);
    expect(sair).toHaveBeenCalledExactlyOnceWith(0);
  });

  it('espera a janela existir e a página terminar de carregar antes de conferir', async () => {
    let chamadas = 0;
    const executar = vi.fn(async () => true);
    const { d, sair } = montar({
      pagina: () => {
        chamadas += 1;
        if (chamadas === 1) return null;
        const p: PaginaFumaca = { carregando: () => chamadas < 4, executar };
        return p;
      },
    });
    expect(await rodarFumaca(d)).toBe(true);
    expect(chamadas).toBe(4);
    expect(executar).toHaveBeenCalledExactlyOnceWith(VERIFICACAO_DA_PAGINA);
    expect(sair).toHaveBeenCalledWith(0);
  });

  it('a tela nunca fica pronta: FUMACA_FALHOU no tempo limite e sai com 1', async () => {
    const { d, linhas, sair } = montar({ pagina: () => ({ carregando: () => false, executar: async () => false }), limiteMs: 1000, intervaloMs: 250 });
    expect(await rodarFumaca(d)).toBe(false);
    expect(linhas).toHaveLength(1);
    expect(linhas[0]).toMatch(new RegExp(`^${MARCA_FALHA}: o chat não carregou a tempo`));
    expect(sair).toHaveBeenCalledExactlyOnceWith(1);
  });

  it('janela que nem chega a existir também falha no tempo limite', async () => {
    const { d, linhas, sair } = montar({ pagina: () => null, limiteMs: 500 });
    expect(await rodarFumaca(d)).toBe(false);
    expect(linhas[0]).toContain(MARCA_FALHA);
    expect(sair).toHaveBeenCalledExactlyOnceWith(1);
  });

  it('módulo nativo que não abre: falha com o motivo e sem dizer OK', async () => {
    const { d, linhas, sair } = montar({
      carregarNativos: async () => {
        throw new Error("Cannot find module '@img/sharp-darwin-x64'");
      },
    });
    expect(await rodarFumaca(d)).toBe(false);
    expect(linhas).toHaveLength(1);
    expect(linhas[0]).toContain(MARCA_FALHA);
    expect(linhas[0]).toContain('@img/sharp-darwin-x64');
    expect(linhas).not.toContain(MARCA_OK);
    expect(sair).toHaveBeenCalledExactlyOnceWith(1);
  });

  it('erro ao executar no renderer também vira falha (não deixa o app aberto)', async () => {
    const { d, sair } = montar({
      pagina: () => ({
        carregando: () => false,
        executar: async () => {
          throw new Error('Render process gone');
        },
      }),
    });
    expect(await rodarFumaca(d)).toBe(false);
    expect(sair).toHaveBeenCalledExactlyOnceWith(1);
  });

  it('a mensagem de falha não carrega token nem chave', async () => {
    const { d, linhas } = montar({
      carregarNativos: async () => {
        throw new Error('falhou com access_token=abcdef123456 e sk-ant-abc123def456ghi789');
      },
    });
    await rodarFumaca(d);
    expect(linhas[0]).not.toContain('abcdef123456');
    expect(linhas[0]).not.toContain('sk-ant-abc123def456ghi789');
  });

  it('o trecho do renderer confere a ponte do preload e a tela desenhada', () => {
    expect(VERIFICACAO_DA_PAGINA).toContain('window.ingles');
    expect(VERIFICACAO_DA_PAGINA).toContain("getElementById('app')");
  });
});

describe('scripts/fumaca.cjs (de fora do app)', () => {
  it('acha o binário certo em cada sistema e arquitetura', () => {
    // O script usa o separador do sistema; o teste compara sempre com "/" para valer também no Windows.
    const barra = (c: string) => c.replaceAll('\\', '/');
    const alvo = (plataforma: string, arq: string, existentes: string[]) => {
      const achou = script.localizarBinario('release', plataforma, arq, (c) => existentes.includes(barra(c)));
      return achou === null ? null : barra(achou);
    };
    const macArm = 'release/mac-arm64/Ingles Desktop.app/Contents/MacOS/Ingles Desktop';
    const macX64 = 'release/mac/Ingles Desktop.app/Contents/MacOS/Ingles Desktop';
    expect(alvo('darwin', 'arm64', [macArm, macX64])).toBe(macArm);
    expect(alvo('darwin', 'x64', [macArm, macX64])).toBe(macX64);
    expect(alvo('win32', 'x64', ['release/win-unpacked/Ingles Desktop.exe'])).toBe('release/win-unpacked/Ingles Desktop.exe');
    expect(alvo('linux', 'x64', ['release/linux-unpacked/ingles-desktop'])).toBe('release/linux-unpacked/ingles-desktop');
    expect(alvo('linux', 'arm64', ['release/linux-arm64-unpacked/ingles-desktop'])).toBe('release/linux-arm64-unpacked/ingles-desktop');
    expect(alvo('linux', 'x64', [])).toBeNull();
  });

  it('o ambiente roda oculto, com pasta própria e sem herdar o modo node nem a conta', () => {
    const env = script.ambienteDaFumaca({ PATH: '/bin', ELECTRON_RUN_AS_NODE: '1', INGLES_SERVIDOR_URL: 'https://x' }, '/tmp/dados', '/tmp/r.txt');
    expect(env.INGLES_TESTE).toBe('1');
    expect(env.INGLES_TESTE_OCULTO).toBe('1');
    expect(env.INGLES_FUMACA).toBe('1');
    expect(env.INGLES_USERDATA).toBe('/tmp/dados');
    expect(env.INGLES_FUMACA_ARQUIVO).toBe('/tmp/r.txt');
    expect(env.INGLES_COFRE).toBe('falso');
    expect(env.INGLES_SERVIDOR_URL).toBe('');
    expect(env.ELECTRON_RUN_AS_NODE).toBeUndefined();
    expect(env.PATH).toBe('/bin');
  });

  it('só o Linux leva --no-sandbox', () => {
    expect(script.argumentosDoApp('linux')).toContain('--no-sandbox');
    expect(script.argumentosDoApp('darwin')).toEqual([]);
    expect(script.argumentosDoApp('win32')).toEqual([]);
  });

  it('avalia o resultado: OK só com a marca e código 0', () => {
    expect(script.avaliar({ codigo: 0, texto: `${MARCA_OK}\n`, estourou: false })).toEqual({ ok: true, motivo: '' });
    expect(script.avaliar({ codigo: 0, texto: '', estourou: false }).ok).toBe(false);
    expect(script.avaliar({ codigo: 1, texto: `${MARCA_OK}\n`, estourou: false }).ok).toBe(false);
    expect(script.avaliar({ codigo: 1, texto: `${MARCA_FALHA}: sharp\n`, estourou: false })).toEqual({ ok: false, motivo: `${MARCA_FALHA}: sharp` });
    expect(script.avaliar({ codigo: null, texto: `${MARCA_OK}\n`, estourou: true })).toEqual({ ok: false, motivo: 'o app não se fechou sozinho a tempo' });
  });
});
