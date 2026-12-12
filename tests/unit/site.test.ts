import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// O site é HTML estático, sem build: estes testes seguram o que não pode quebrar
// (links entre as páginas, rodapé legal, o que o texto promete e o que o app cumpre).

const RAIZ = join(__dirname, '..', '..', 'site');
const PAGINAS = ['index.html', 'termos.html', 'privacidade.html'] as const;

function ler(nome: string): string {
  return readFileSync(join(RAIZ, nome), 'utf8');
}

function atributos(html: string, tag: string, atributo: string): string[] {
  const achados: string[] = [];
  const re = new RegExp(`<${tag}\\b[^>]*?\\s${atributo}="([^"]*)"`, 'g');
  for (const m of html.matchAll(re)) achados.push(m[1] ?? '');
  return achados;
}

function ids(html: string): Set<string> {
  return new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1] ?? ''));
}

function semTags(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ');
}

describe('site: arquivos e links', () => {
  it.each(PAGINAS)('%s existe e é uma página pt-BR completa', (nome) => {
    expect(existsSync(join(RAIZ, nome))).toBe(true);
    const html = ler(nome);
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(html).toContain('<html lang="pt-BR">');
    expect(html).toContain('<title>');
    expect(html).toContain('<meta name="viewport"');
  });

  it.each(PAGINAS)('%s: links internos e âncoras apontam para algo que existe', (nome) => {
    const html = ler(nome);
    for (const href of atributos(html, 'a', 'href')) {
      if (/^(https?:|mailto:|data:)/.test(href)) continue;
      const [arquivo, ancora] = href.split('#') as [string, string | undefined];
      const alvo = arquivo === '' ? nome : arquivo;
      expect(existsSync(join(RAIZ, alvo)), `${nome} -> ${href}`).toBe(true);
      if (ancora) expect(ids(ler(alvo)).has(ancora), `${nome} -> ${href}`).toBe(true);
    }
  });

  it.each(PAGINAS)('%s: aria-labelledby aponta para um id da própria página', (nome) => {
    const html = ler(nome);
    const existentes = ids(html);
    for (const id of atributos(html, '[a-z0-9]+', 'aria-labelledby')) {
      expect(existentes.has(id), `${nome}: ${id}`).toBe(true);
    }
  });

  it.each(PAGINAS)('%s: rodapé com os dois documentos legais', (nome) => {
    const html = ler(nome);
    const rodape = html.slice(html.indexOf('<footer'));
    expect(rodape).toContain('href="termos.html"');
    expect(rodape).toContain('href="privacidade.html"');
  });

  it.each(PAGINAS)('%s: nada de script ou estilo de fora, e link externo é https com rel="noopener"', (nome) => {
    const html = ler(nome);
    for (const src of atributos(html, 'script', 'src')) expect(src.startsWith('http'), `${nome}: ${src}`).toBe(false);
    for (const href of atributos(html, 'link', 'href')) expect(href.startsWith('http'), `${nome}: ${href}`).toBe(false);
    for (const m of html.matchAll(/<a\b[^>]*\shref="(https?:[^"]*)"[^>]*>/g)) {
      expect(m[1]?.startsWith('https://'), `${nome}: ${m[1]}`).toBe(true);
      expect(m[0], `${nome}: ${m[1]}`).toMatch(/rel="[^"]*noopener/);
    }
  });
});

describe('site: página inicial', () => {
  const html = ler('index.html');
  const texto = semTags(html);

  it('o plano Grátis promete 10 pedidos por dia, como o servidor aplica', () => {
    expect(texto).toContain('10 pedidos ao tutor por dia');
  });

  it('Pro e Fluente não assinam pelo site: levam ao download e mandam assinar pelo app', () => {
    expect(texto).toContain('Baixar para assinar o Pro');
    expect(texto).toContain('Baixar para assinar o Fluente');
    expect(texto.match(/Assine pelo app/g)?.length).toBe(2);
    expect(html).not.toMatch(/href="#"/);
    expect(html).not.toContain('checkout');
  });

  it('o selo do plano do meio é "Recomendado"', () => {
    expect(texto).toContain('Recomendado');
    expect(texto).not.toContain('Mais escolhido');
  });

  it('ensina a abrir o app no Mac pela primeira vez, com o nome real do botão', () => {
    const secao = html.slice(html.indexOf('id="primeira-vez"'), html.indexOf('id="perguntas"'));
    const sem = semTags(secao);
    expect(sem).toContain('Abrir Mesmo Assim');
    expect(sem).toContain('Privacidade e Segurança');
    expect(html).toContain('href="#primeira-vez"');
  });

  it('avisa que no Mac a atualização é pelo aviso do app', () => {
    expect(texto).toMatch(/atualiz/i);
    expect(texto).toMatch(/Mac[^.]*\b(manual|aviso|Baixar)/i);
  });

  it('o FAQ fala de cancelar e de excluir a conta', () => {
    expect(texto).toContain('Posso cancelar?');
    expect(texto).toMatch(/excluir a conta/);
  });

  it('diz que o pagamento é pela Stripe', () => {
    expect(texto).toContain('Stripe');
  });
});

describe('site: política de privacidade', () => {
  const html = ler('privacidade.html');
  const texto = semTags(html);

  it('lista o que guarda e o que não guarda', () => {
    expect(texto).toMatch(/E-mail/);
    expect(texto).toMatch(/Plano e assinatura/);
    expect(texto).toMatch(/Contagem de uso/);
    expect(texto).toMatch(/O texto dos seus pedidos/);
    expect(texto).toMatch(/A sua voz/);
  });

  it('diz com quem divide: Stripe, Anthropic, Supabase e Vercel', () => {
    for (const nome of ['Stripe', 'Anthropic', 'Supabase', 'Vercel']) expect(texto).toContain(nome);
  });

  it('explica a exclusão da conta dentro do app e o que a Stripe mantém', () => {
    expect(texto).toContain('Excluir conta');
    expect(texto).toMatch(/Preferências/);
    expect(texto).toMatch(/sem reembolso automático/);
    expect(texto).toMatch(/Stripe continua guardando/);
  });

  it('cita a LGPD, os direitos do art. 18, o prazo de resposta e a ANPD', () => {
    expect(texto).toContain('LGPD');
    expect(texto).toContain('art. 18');
    expect(texto).toContain('15 dias');
    expect(texto).toContain('ANPD');
    expect(html).toContain('https://www.gov.br/anpd/pt-br');
  });

  it('declara que o site não usa cookies nem análise', () => {
    expect(texto).toMatch(/não usa cookies/);
  });
});

describe('site: termos de uso', () => {
  const html = ler('termos.html');
  const texto = semTags(html);

  it('define "pedido" e os três planos com os preços do contrato', () => {
    expect(texto).toMatch(/Pedido é cada vez/);
    expect(texto).toContain('10 pedidos ao tutor por dia');
    for (const preco of ['19,90', '149', '49,90', '399']) expect(texto).toContain(preco);
  });

  it('cobre pagamento, cancelamento, arrependimento, atraso e exclusão', () => {
    expect(texto).toContain('Stripe');
    expect(texto).toMatch(/Cancelar assinatura/);
    expect(texto).toContain('art. 49');
    expect(texto).toMatch(/7 dias/);
    expect(texto).toMatch(/Gerenciar assinatura/);
    expect(texto).toMatch(/encerra a assinatura na hora, sem reembolso automático/);
  });

  it('manda o leitor Mac para o passo a passo da página inicial', () => {
    expect(html).toContain('href="index.html#primeira-vez"');
    expect(texto).toContain('Abrir Mesmo Assim');
  });
});

describe('site: lacunas para o dono preencher', () => {
  it.each(['termos.html', 'privacidade.html'] as const)('%s: toda marca TODO fica em destaque visível', (nome) => {
    const html = ler(nome);
    const semComentarios = html.replace(/<!--[\s\S]*?-->/g, '');
    const marcas = semComentarios.match(/TODO/g) ?? [];
    const destacadas = semComentarios.match(/<mark class="todo">\[TODO:[^\]]+\]<\/mark>/g) ?? [];
    expect(marcas.length).toBeGreaterThan(0);
    expect(destacadas.length).toBe(marcas.length);
  });

  it('nenhuma página inventa e-mail de contato', () => {
    for (const nome of PAGINAS) expect(ler(nome), nome).not.toMatch(/mailto:|[\w.+-]+@[\w-]+\.[a-z]{2,}/i);
  });

  it('a regra de estilo do destaque existe', () => {
    expect(ler('style.css')).toMatch(/\.todo\s*\{/);
  });
});
