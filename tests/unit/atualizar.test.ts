import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  Atualizador,
  INTERVALO_VERIFICACAO_MS,
  PRIMEIRA_VERIFICACAO_MS,
  URL_ULTIMA_VERSAO,
  type ModoAtualizacao,
  modoDaPlataforma,
  motivoDesligado,
} from '../../src/main/atualizar';
import { AutoUpdaterFalso } from '../../src/main/atualizar-falso';
import { SEM_ATUALIZACAO, textoDaFaixa } from '../../src/shared/atualizacao';
import type { EstadoAtualizacao } from '../../src/shared/atualizacao';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function montar(modo: ModoAtualizacao) {
  const updater = new AutoUpdaterFalso();
  const abertas: string[] = [];
  const estados: EstadoAtualizacao[] = [];
  const logs: string[] = [];
  const a = new Atualizador({
    updater,
    modo,
    abrirExterno: (url) => {
      abertas.push(url);
    },
    aoMudar: (e) => estados.push(e),
    log: (l) => logs.push(l),
  });
  a.iniciar();
  return { a, updater, abertas, estados, logs };
}

describe('motivoDesligado', () => {
  const base = { empacotado: true, teste: false, oculto: false, plataforma: 'win32' as NodeJS.Platform, appImage: undefined };

  it('liga no app empacotado do Windows, do Mac e do AppImage', () => {
    expect(motivoDesligado(base)).toBeNull();
    expect(motivoDesligado({ ...base, plataforma: 'darwin' })).toBeNull();
    expect(motivoDesligado({ ...base, plataforma: 'linux', appImage: '/home/a/app.AppImage' })).toBeNull();
  });

  it('desliga em desenvolvimento, nos testes e no modo oculto', () => {
    expect(motivoDesligado({ ...base, empacotado: false })).toMatch(/desenvolvimento/);
    expect(motivoDesligado({ ...base, teste: true })).toMatch(/teste/);
    expect(motivoDesligado({ ...base, oculto: true })).toMatch(/teste/);
  });

  it('desliga no Linux fora do AppImage (deb, pasta solta)', () => {
    expect(motivoDesligado({ ...base, plataforma: 'linux' })).toMatch(/AppImage/);
  });
});

describe('modoDaPlataforma', () => {
  it('Mac só avisa (sem assinatura da Apple não instala sozinho); o resto baixa e instala', () => {
    expect(modoDaPlataforma('darwin')).toBe('so-avisar');
    expect(modoDaPlataforma('win32')).toBe('completo');
    expect(modoDaPlataforma('linux')).toBe('completo');
  });
});

describe('Atualizador: Windows e Linux (completo)', () => {
  it('baixa em segundo plano e instala ao sair', () => {
    const { updater } = montar('completo');
    expect(updater.autoDownload).toBe(true);
    expect(updater.autoInstallOnAppQuit).toBe(true);
  });

  it('verifica uns 20 segundos depois de abrir e a cada 6 horas', async () => {
    const { updater } = montar('completo');
    await vi.advanceTimersByTimeAsync(PRIMEIRA_VERIFICACAO_MS - 1);
    expect(updater.verificacoes).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(updater.verificacoes).toBe(1);
    await vi.advanceTimersByTimeAsync(INTERVALO_VERIFICACAO_MS);
    expect(updater.verificacoes).toBe(2);
    await vi.advanceTimersByTimeAsync(INTERVALO_VERIFICACAO_MS);
    expect(updater.verificacoes).toBe(3);
  });

  it('versão disponível ainda não é para reiniciar: mostra "Baixando a versão X…" até terminar o download', () => {
    const { a, updater, estados } = montar('completo');
    updater.emitir('update-available', '1.2.0');
    expect(estados).toEqual([{ tipo: 'baixando', versao: '1.2.0', rotulo: 'Baixando a versão 1.2.0…' }]);
    // Não há o que clicar enquanto baixa: nem instala, nem abre o navegador.
    a.executar();
    expect(updater.instalacoes).toEqual([]);
  });

  it('do "Baixando…" passa para "Reiniciar para atualizar (X)" quando o download termina', () => {
    const { updater, estados } = montar('completo');
    updater.emitir('update-available', '1.2.0');
    updater.emitir('update-downloaded', '1.2.0');
    expect(estados.map((e) => e.tipo)).toEqual(['baixando', 'reiniciar']);
  });

  it('se o download falha, o "Baixando…" sai do menu e a próxima verificação tenta de novo', async () => {
    const { updater, estados } = montar('completo');
    updater.emitir('update-available', '1.2.0');
    updater.emitirErro(new Error('rede caiu'));
    expect(estados.map((e) => e.tipo)).toEqual(['baixando', 'nenhuma']);
    await vi.advanceTimersByTimeAsync(PRIMEIRA_VERIFICACAO_MS);
    expect(updater.verificacoes).toBe(1);
  });

  it('com a versão baixada, mostra "Reiniciar para atualizar" e o clique instala e reabre o app', () => {
    const { a, updater, estados } = montar('completo');
    updater.emitir('update-downloaded', '1.2.0');
    expect(estados).toEqual([{ tipo: 'reiniciar', versao: '1.2.0', rotulo: 'Reiniciar para atualizar (1.2.0)' }]);
    a.executar();
    expect(updater.instalacoes).toEqual([{ silencioso: false, reabrir: true }]);
  });

  it('depois de baixar, não procura de novo', async () => {
    const { updater } = montar('completo');
    updater.emitir('update-downloaded', '1.2.0');
    await vi.advanceTimersByTimeAsync(PRIMEIRA_VERIFICACAO_MS + INTERVALO_VERIFICACAO_MS);
    expect(updater.verificacoes).toBe(0);
  });

  it('não abre o navegador (isso é do Mac)', () => {
    const { a, updater, abertas } = montar('completo');
    updater.emitir('update-downloaded', '1.2.0');
    a.executar();
    expect(abertas).toEqual([]);
  });
});

describe('Atualizador: Mac sem assinatura (só avisar)', () => {
  it('não baixa nem instala sozinho', () => {
    const { updater } = montar('so-avisar');
    expect(updater.autoDownload).toBe(false);
    expect(updater.autoInstallOnAppQuit).toBe(false);
  });

  it('detecta a versão nova e mostra "Baixar a versão X"', () => {
    const { updater, estados } = montar('so-avisar');
    updater.emitir('update-available', '1.2.0');
    expect(estados).toEqual([{ tipo: 'baixar', versao: '1.2.0', rotulo: 'Baixar a versão 1.2.0' }]);
  });

  it('o clique abre a página da última versão no GitHub e nunca instala', () => {
    const { a, updater, abertas } = montar('so-avisar');
    updater.emitir('update-available', '1.2.0');
    a.executar();
    expect(abertas).toEqual(['https://github.com/iurymagano/ingles-desktop/releases/latest']);
    expect(URL_ULTIMA_VERSAO).toBe(abertas[0]);
    expect(updater.instalacoes).toEqual([]);
  });

  it('um "baixado" que viesse por engano não vira botão de reiniciar', () => {
    const { updater, estados } = montar('so-avisar');
    updater.emitir('update-downloaded', '1.2.0');
    expect(estados).toEqual([]);
  });

  it('continua procurando (uma versão ainda mais nova troca o aviso)', async () => {
    const { updater, estados } = montar('so-avisar');
    updater.emitir('update-available', '1.2.0');
    await vi.advanceTimersByTimeAsync(PRIMEIRA_VERIFICACAO_MS);
    expect(updater.verificacoes).toBe(1);
    updater.emitir('update-available', '1.3.0');
    expect(estados.map((e) => e.versao)).toEqual(['1.2.0', '1.3.0']);
  });

  it('o mesmo aviso repetido não dispara outra notificação', () => {
    const { updater, estados } = montar('so-avisar');
    updater.emitir('update-available', '1.2.0');
    updater.emitir('update-available', '1.2.0');
    expect(estados).toHaveLength(1);
  });
});

describe('Atualizador: falhas e entradas ruins', () => {
  it('falha na verificação só vai para o log, sem derrubar nada', async () => {
    const { a, updater, logs } = montar('completo');
    updater.falhar = new Error('sem rede');
    await expect(a.verificar()).resolves.toBeUndefined();
    expect(logs.join('\n')).toContain('não consegui verificar');
    expect(a.estado().tipo).toBe('nenhuma');
  });

  it('erro do atualizador vai para o log, sem token', () => {
    const { updater, logs } = montar('completo');
    updater.emitirErro(new Error('falhou com Bearer abcdef1234567890'));
    expect(logs.join('\n')).not.toContain('abcdef1234567890');
  });

  it('uma verificação por vez', async () => {
    const { a, updater } = montar('completo');
    await Promise.all([a.verificar(), a.verificar()]);
    // as duas começaram juntas: só a primeira entra
    expect(updater.verificacoes).toBe(1);
  });

  it.each(['', '1.2', 'rm -rf /', '<b>1.0.0</b>', '1.2.0\nBaixar'])('ignora o número de versão "%s"', (versao) => {
    const { updater, estados } = montar('so-avisar');
    updater.emitir('update-available', versao);
    expect(estados).toEqual([]);
  });

  it('parar cancela as verificações agendadas', async () => {
    const { a, updater } = montar('completo');
    a.parar();
    await vi.advanceTimersByTimeAsync(PRIMEIRA_VERIFICACAO_MS + INTERVALO_VERIFICACAO_MS);
    expect(updater.verificacoes).toBe(0);
  });

  it('executar sem versão nova não faz nada', () => {
    const { a, updater, abertas } = montar('so-avisar');
    a.executar();
    expect(abertas).toEqual([]);
    expect(updater.instalacoes).toEqual([]);
  });
});

describe('faixa de aviso de versão', () => {
  it('no Mac diz que a versão está disponível e oferece Baixar', () => {
    expect(textoDaFaixa({ tipo: 'baixar', versao: '1.4.0', rotulo: 'Baixar a versão 1.4.0' })).toEqual({ texto: 'Versão 1.4.0 disponível.', botao: 'Baixar' });
  });
  it('no Windows e no Linux diz que está pronta e oferece Reiniciar para atualizar', () => {
    expect(textoDaFaixa({ tipo: 'reiniciar', versao: '1.4.0', rotulo: 'x' })).toEqual({
      texto: 'Versão 1.4.0 pronta para instalar.',
      botao: 'Reiniciar para atualizar',
    });
  });
  it('enquanto baixa (Windows e Linux) não mostra faixa: só o menu da bandeja avisa', () => {
    expect(textoDaFaixa({ tipo: 'baixando', versao: '1.4.0', rotulo: 'Baixando a versão 1.4.0…' })).toBeNull();
  });
  it('sem versão nova não mostra faixa', () => {
    expect(textoDaFaixa(SEM_ATUALIZACAO)).toBeNull();
    expect(textoDaFaixa({ tipo: 'baixar', versao: null, rotulo: null })).toBeNull();
  });
});
