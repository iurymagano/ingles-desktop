import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { comandosNativos, montarCadeia } from '../../src/main/voz/escolha';
import { VozNativa } from '../../src/main/voz/nativo';
import { escolherVozNavegador, pontuarVozEn } from '../../src/shared/vozes';

describe('montarCadeia', () => {
  it('automática: Kokoro, Fish (só se configurada), sistema por último', () => {
    expect(montarCadeia({ preferencia: 'auto', temFish: false })).toEqual(['kokoro', 'sistema']);
    expect(montarCadeia({ preferencia: 'auto', temFish: true })).toEqual(['kokoro', 'fish', 'sistema']);
  });
  it('Kokoro escolhido: cai para o sistema', () => {
    expect(montarCadeia({ preferencia: 'kokoro', temFish: true })).toEqual(['kokoro', 'sistema']);
  });
  it('Fish escolhida: vem primeiro, com Kokoro e sistema de reserva; sem credenciais é ignorada', () => {
    expect(montarCadeia({ preferencia: 'fish', temFish: true })).toEqual(['fish', 'kokoro', 'sistema']);
    expect(montarCadeia({ preferencia: 'fish', temFish: false })).toEqual(['kokoro', 'sistema']);
  });
  it('sistema escolhido: só o sistema', () => {
    expect(montarCadeia({ preferencia: 'sistema', temFish: true })).toEqual(['sistema']);
  });
  it('toda cadeia termina no sistema', () => {
    for (const preferencia of ['auto', 'kokoro', 'fish', 'sistema'] as const) {
      for (const temFish of [true, false]) {
        expect(montarCadeia({ preferencia, temFish }).at(-1)).toBe('sistema');
      }
    }
  });
});

describe('comandosNativos por plataforma', () => {
  it('mac: say com Samantha, depois say sem voz fixa', () => {
    const c = comandosNativos('darwin', 'hello there', 1);
    expect(c[0]).toMatchObject({ motor: 'say', cmd: 'say' });
    expect(c[0]?.args).toEqual(['-v', 'Samantha', '-r', '175', '--', 'hello there']);
    expect(c[1]?.args).not.toContain('Samantha');
  });
  it('Linux: spd-say em inglês e depois espeak-ng en-us', () => {
    const c = comandosNativos('linux', 'hello', 1);
    expect(c.map((x) => x.cmd)).toEqual(['spd-say', 'espeak-ng']);
    expect(c[0]?.args).toContain('en');
    expect(c[1]?.args).toEqual(expect.arrayContaining(['-v', 'en-us']));
  });
  it('Windows: o texto vai por variável de ambiente, nunca dentro do comando', () => {
    const texto = `"; Remove-Item C:\\ -Recurse; "`;
    const [c] = comandosNativos('win32', texto, 1);
    expect(c?.motor).toBe('powershell');
    expect(c?.env?.INGLES_TEXTO).toBe(texto);
    expect(c?.args.join(' ')).not.toContain('Remove-Item');
  });
  it('o texto nunca é interpretado como opção (vai depois de --)', () => {
    for (const p of ['darwin', 'linux'] as const) {
      for (const c of comandosNativos(p, '-rm', 1)) {
        expect(c.args.at(-2)).toBe('--');
        expect(c.args.at(-1)).toBe('-rm');
      }
    }
  });
  it('a velocidade entra no comando', () => {
    expect(comandosNativos('darwin', 'x', 1.2)[0]?.args).toContain('210');
    expect(comandosNativos('linux', 'x', 1.2)[0]?.args).toContain('20');
  });
  it('plataforma desconhecida: nenhum comando', () => {
    expect(comandosNativos('aix' as NodeJS.Platform, 'x', 1)).toEqual([]);
  });
});

describe('escolherVozNavegador', () => {
  const v = (name: string, lang: string) => ({ name, lang });
  it('mac prefere Samantha/Ava em en-US', () => {
    const vozes = [v('Alex', 'en-US'), v('Daniel', 'en-GB'), v('Samantha', 'en-US'), v('Thomas', 'fr-FR')];
    expect(escolherVozNavegador(vozes, 'darwin')?.name).toBe('Samantha');
    expect(escolherVozNavegador([v('Ava (Premium)', 'en-US'), v('Alex', 'en-US')], 'darwin')?.name).toBe('Ava (Premium)');
  });
  it('Windows prefere as vozes "Online (Natural)"', () => {
    const vozes = [
      v('Microsoft Zira Desktop - English (United States)', 'en-US'),
      v('Microsoft Aria Online (Natural) - English (United States)', 'en-US'),
    ];
    expect(escolherVozNavegador(vozes, 'win32')?.name).toContain('Online (Natural)');
  });
  it('aceita en-GB quando não há en-US', () => {
    expect(escolherVozNavegador([v('Serena', 'en-GB'), v('Paulina', 'es-MX')], 'darwin')?.name).toBe('Serena');
  });
  it('sem voz em inglês devolve null (aí entra o comando nativo)', () => {
    expect(escolherVozNavegador([v('Luciana', 'pt-BR')], 'linux')).toBeNull();
    expect(escolherVozNavegador([], 'linux')).toBeNull();
    expect(pontuarVozEn(v('x', 'pt-BR'), 'darwin')).toBe(-1);
  });
  it('aceita idioma com sublinhado (en_US)', () => {
    expect(escolherVozNavegador([v('Samantha', 'en_US')], 'darwin')?.name).toBe('Samantha');
  });
});

describe('VozNativa (com process.platform simulado)', () => {
  const original = Object.getOwnPropertyDescriptor(process, 'platform');
  afterEach(() => {
    if (original) Object.defineProperty(process, 'platform', original);
  });

  function filhoFalso(codigo: number | 'erro') {
    const f = new EventEmitter() as EventEmitter & { kill: () => boolean; killed: boolean };
    f.killed = false;
    f.kill = () => {
      f.killed = true;
      f.emit('close', null, 'SIGTERM');
      return true;
    };
    queueMicrotask(() => (codigo === 'erro' ? f.emit('error', new Error('ENOENT')) : f.emit('close', codigo, null)));
    return f;
  }

  it('Linux: se spd-say não existe, tenta o espeak-ng', async () => {
    Object.defineProperty(process, 'platform', { value: 'linux' });
    const chamados: string[] = [];
    const executar = vi.fn((cmd: string) => {
      chamados.push(cmd);
      return filhoFalso(cmd === 'spd-say' ? 'erro' : 0);
    });
    const nativa = new VozNativa(process.platform, executar as never);
    const r = await nativa.falar('hello', 1);
    expect(chamados).toEqual(['spd-say', 'espeak-ng']);
    expect(r?.motor).toBe('espeak-ng');
  });

  it('mac: usa o say', async () => {
    Object.defineProperty(process, 'platform', { value: 'darwin' });
    const executar = vi.fn(() => filhoFalso(0));
    const r = await new VozNativa(process.platform, executar as never).falar('hello', 1);
    expect(r?.motor).toBe('say');
    expect(executar).toHaveBeenCalledTimes(1);
  });

  it('nenhum comando disponível: devolve null', async () => {
    Object.defineProperty(process, 'platform', { value: 'linux' });
    const executar = vi.fn(() => filhoFalso('erro'));
    expect(await new VozNativa(process.platform, executar as never).falar('hello', 1)).toBeNull();
    expect(executar).toHaveBeenCalledTimes(2);
  });

  it('um áudio novo interrompe o anterior', async () => {
    const filhos: Array<ReturnType<typeof filhoFalso>> = [];
    const executar = vi.fn(() => {
      const f = new EventEmitter() as EventEmitter & { kill: () => boolean; killed: boolean };
      f.killed = false;
      f.kill = () => {
        f.killed = true;
        f.emit('close', null, 'SIGTERM');
        return true;
      };
      filhos.push(f as never);
      return f;
    });
    const nativa = new VozNativa('darwin', executar as never);
    const primeira = nativa.falar('um', 1);
    const segunda = nativa.falar('dois', 1);
    expect(await primeira).toBeNull();
    (filhos[1] as unknown as EventEmitter).emit('close', 0, null);
    expect((await segunda)?.motor).toBe('say');
    expect(filhos[0]?.killed).toBe(true);
  });
});
