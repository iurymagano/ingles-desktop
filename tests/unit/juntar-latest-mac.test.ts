import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const requerer = createRequire(import.meta.url);
const { juntar } = requerer('../../scripts/juntar-latest-mac.cjs') as {
  juntar: (a: string, b: string, origemA?: string, origemB?: string) => string;
};
const yaml = requerer('js-yaml') as { load: (texto: string) => { version: string; files: Array<{ url: string; sha512: string; size: number }>; path: string; sha512: string; releaseDate: string } };

const ARM64 = `version: 1.2.0
files:
  - url: ingles-desktop-1.2.0-mac-arm64.zip
    sha512: AAAA
    size: 100
  - url: ingles-desktop-1.2.0-mac-arm64.dmg
    sha512: BBBB
    size: 110
    blockMapSize: 9
path: ingles-desktop-1.2.0-mac-arm64.zip
sha512: AAAA
releaseDate: '2026-12-12T10:00:00.000Z'
`;

const X64 = `version: 1.2.0
files:
  - url: ingles-desktop-1.2.0-mac-x64.zip
    sha512: CCCC
    size: 120
  - url: ingles-desktop-1.2.0-mac-x64.dmg
    sha512: DDDD
    size: 130
path: ingles-desktop-1.2.0-mac-x64.zip
sha512: CCCC
releaseDate: '2026-12-12T10:05:00.000Z'
`;

describe('juntar latest-mac.yml', () => {
  it('lista os arquivos das duas arquiteturas e mantém o resto da primeira', () => {
    const r = yaml.load(juntar(ARM64, X64));
    expect(r.version).toBe('1.2.0');
    expect(r.files.map((f) => f.url)).toEqual([
      'ingles-desktop-1.2.0-mac-arm64.zip',
      'ingles-desktop-1.2.0-mac-arm64.dmg',
      'ingles-desktop-1.2.0-mac-x64.zip',
      'ingles-desktop-1.2.0-mac-x64.dmg',
    ]);
    expect(r.files[1]).toMatchObject({ sha512: 'BBBB', size: 110, blockMapSize: 9 });
    expect(r.path).toBe('ingles-desktop-1.2.0-mac-arm64.zip');
    expect(r.sha512).toBe('AAAA');
    expect(r.releaseDate).toBe('2026-12-12T10:05:00.000Z');
  });

  it('não repete o mesmo arquivo quando as duas listas se cruzam', () => {
    const r = yaml.load(juntar(ARM64, ARM64));
    expect(r.files).toHaveLength(2);
  });

  it('recusa versões diferentes', () => {
    expect(() => juntar(ARM64, X64.replace('version: 1.2.0', 'version: 1.3.0'), 'a.yml', 'b.yml')).toThrow(/versões não batem.*a\.yml.*1\.2\.0.*b\.yml.*1\.3\.0/);
  });

  it('recusa arquivo que não é um latest-mac.yml', () => {
    expect(() => juntar('qualquer coisa', X64, 'ruim.yml')).toThrow(/ruim\.yml: não parece um latest-mac\.yml/);
    expect(() => juntar(ARM64, 'version: 1.2.0\nfiles: []\n', 'a', 'vazio.yml')).toThrow(/vazio\.yml/);
    expect(() => juntar(ARM64, 'version: 1.2.0\nfiles:\n  - size: 3\n', 'a', 'semurl.yml')).toThrow(/sem url ou sha512/);
  });
});
