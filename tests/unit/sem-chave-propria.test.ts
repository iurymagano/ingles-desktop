import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

// O app não tem chave própria da Anthropic: todo pedido ao tutor vai pelo servidor, com login. Este teste olha o
// código-fonte do app (não o do servidor) e falha se a chave, o modelo ou um canal para eles voltar.

const RAIZ = join(__dirname, '..', '..', 'src');

function arquivos(pasta: string): string[] {
  return readdirSync(pasta).flatMap((nome) => {
    const caminho = join(pasta, nome);
    return statSync(caminho).isDirectory() ? arquivos(caminho) : [caminho];
  });
}

// `sanitizar.ts` é módulo puro dividido com o servidor e só esconde o valor de variáveis em mensagens de erro.
const PERMITIDOS = new Set(['main/tutor/sanitizar.ts']);
const ARQUIVOS = arquivos(RAIZ)
  .filter((c) => /\.(ts|css|html)$/.test(c))
  .map((c) => ({ nome: relative(RAIZ, c).split(sep).join('/'), texto: readFileSync(c, 'utf8') }))
  .filter((a) => !PERMITIDOS.has(a.nome));

describe('o app não tem chave própria da Anthropic', () => {
  it('o código do app não lê a chave nem o modelo do ambiente', () => {
    const achados = ARQUIVOS.filter((a) => /ANTHROPIC_API_KEY|AI_MODEL/.test(a.texto)).map((a) => a.nome);
    expect(achados).toEqual([]);
  });

  it('não sobra campo, canal, modo nem texto de chave própria', () => {
    const sobras = /chaveClaude|obterChaveClaude|chave-propria|seg-claude|Minha chave da Anthropic|usar minha chave/i;
    const achados = ARQUIVOS.filter((a) => sobras.test(a.texto)).map((a) => a.nome);
    expect(achados).toEqual([]);
  });

  it('os segredos guardados são só da Fish', () => {
    const ipc = ARQUIVOS.find((a) => a.nome === 'main/ipc.ts')?.texto ?? '';
    expect(ipc).toMatch(/z\.enum\(\['fishChave', 'fishVoiceId'\]\)/);
    const tipos = ARQUIVOS.find((a) => a.nome === 'shared/tipos.ts')?.texto ?? '';
    expect(tipos).toMatch(/CampoSegredo = 'fishChave' \| 'fishVoiceId'/);
  });
});
