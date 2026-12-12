import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

/**
 * Testa a migration de verdade (Postgres via PGlite). O Supabase traz de fábrica o schema `auth`,
 * os papéis anon/authenticated/service_role e os privilégios padrão do schema public; aqui eles
 * são recriados à mão, o mínimo para a migration rodar do mesmo jeito.
 */
const MIGRATIONS = ['0001_inicial.sql', '0002_falhas_login.sql'].map((nome) =>
  readFileSync(new URL(`../supabase/migrations/${nome}`, import.meta.url), 'utf8'),
);

const PREPARO = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key, email text);
  grant usage on schema public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
`;

const CONTA_A = '11111111-1111-4111-8111-111111111111';
const CONTA_B = '22222222-2222-4222-8222-222222222222';

let db: PGlite;

async function criarConta(id: string, email: string) {
  await db.query('insert into auth.users (id, email) values ($1, $2)', [id, email]);
  await db.query('insert into public.contas (id, email) values ($1, $2)', [id, email]);
}

async function pedido(conta: string, dia: string, limiteDia: number | null, limiteMes: number | null) {
  const r = await db.query<{ permitido: boolean; bloqueio: string | null; hoje: number; mes: number }>(
    'select * from public.registrar_pedido($1::uuid, $2::date, $3::integer, $4::integer)',
    [conta, dia, limiteDia, limiteMes],
  );
  return r.rows[0]!;
}

async function codigo(chaves: string[], agora: string, porMinuto = 1, porHora = 5) {
  const r = await db.query<{ permitido: boolean; motivo: string | null; espera: number }>(
    'select * from public.registrar_codigo($1::text[], $2::timestamptz, $3::integer, $4::integer)',
    [chaves, agora, porMinuto, porHora],
  );
  return r.rows[0]!;
}

// Um banco só para o arquivo (criar um por teste levaria mais de 15 s); cada teste começa com as tabelas vazias.
beforeAll(async () => {
  db = new PGlite();
  await db.exec(PREPARO);
  for (const migration of MIGRATIONS) await db.exec(migration);
});

afterAll(async () => {
  await db.close();
});

beforeEach(async () => {
  await db.exec('reset role');
  await db.exec('truncate auth.users, public.contas, public.assinaturas, public.uso_diario, public.tentativas_codigo, public.falhas_login, public.eventos_pagamento restart identity cascade');
  await criarConta(CONTA_A, 'a@exemplo.com');
  await criarConta(CONTA_B, 'b@exemplo.com');
});

describe('registrar_pedido', () => {
  it('conta um pedido por vez e devolve os contadores do dia e do mês', async () => {
    expect(await pedido(CONTA_A, '2026-12-12', 10, null)).toEqual({ permitido: true, bloqueio: null, hoje: 1, mes: 1 });
    expect(await pedido(CONTA_A, '2026-12-12', 10, null)).toEqual({ permitido: true, bloqueio: null, hoje: 2, mes: 2 });
    expect(await pedido(CONTA_A, '2026-12-13', 10, null)).toEqual({ permitido: true, bloqueio: null, hoje: 1, mes: 3 });
  });

  it('o 11º pedido do dia é barrado e não é contado', async () => {
    for (let i = 1; i <= 10; i++) expect((await pedido(CONTA_A, '2026-12-12', 10, null)).hoje).toBe(i);
    expect(await pedido(CONTA_A, '2026-12-12', 10, null)).toEqual({ permitido: false, bloqueio: 'dia', hoje: 10, mes: 10 });
    expect(await pedido(CONTA_A, '2026-12-12', 10, null)).toMatchObject({ permitido: false, hoje: 10 });
    const { rows } = await db.query<{ pedidos: number }>('select pedidos from public.uso_diario where conta_id = $1', [CONTA_A]);
    expect(rows).toEqual([{ pedidos: 10 }]);
  });

  it('o dia seguinte começa do zero (virada do dia)', async () => {
    for (let i = 0; i < 10; i++) await pedido(CONTA_A, '2026-12-12', 10, null);
    expect(await pedido(CONTA_A, '2026-12-13', 10, null)).toEqual({ permitido: true, bloqueio: null, hoje: 1, mes: 11 });
  });

  it('o teto mensal barra com bloqueio "mes", e o mês seguinte começa do zero (virada do mês)', async () => {
    for (let i = 0; i < 5; i++) await pedido(CONTA_A, `2026-11-${10 + i}`, null, 5);
    expect(await pedido(CONTA_A, '2026-11-30', null, 5)).toEqual({ permitido: false, bloqueio: 'mes', hoje: 0, mes: 5 });
    expect(await pedido(CONTA_A, '2026-12-01', null, 5)).toEqual({ permitido: true, bloqueio: null, hoje: 1, mes: 1 });
  });

  it('o limite do dia vale antes do do mês quando os dois estouram', async () => {
    for (let i = 0; i < 3; i++) await pedido(CONTA_A, '2026-12-12', null, null);
    expect((await pedido(CONTA_A, '2026-12-12', 3, 3)).bloqueio).toBe('dia');
  });

  it('cada conta tem o seu contador', async () => {
    await pedido(CONTA_A, '2026-12-12', 10, null);
    await pedido(CONTA_A, '2026-12-12', 10, null);
    expect(await pedido(CONTA_B, '2026-12-12', 10, null)).toMatchObject({ hoje: 1, mes: 1 });
  });

  it('conta que não existe dá erro (e não cria uso solto)', async () => {
    await expect(pedido('33333333-3333-4333-8333-333333333333', '2026-12-12', 10, null)).rejects.toThrow(/conta_inexistente/);
  });

  it('pedidos em paralelo nunca passam do limite', async () => {
    const resultados = await Promise.all(Array.from({ length: 25 }, () => pedido(CONTA_A, '2026-12-12', 10, null)));
    expect(resultados.filter((r) => r.permitido)).toHaveLength(10);
    expect((await db.query<{ pedidos: number }>('select pedidos from public.uso_diario')).rows).toEqual([{ pedidos: 10 }]);
  });
});

describe('devolver_pedido e ler_uso', () => {
  it('devolver desfaz uma contagem, e nunca passa de zero', async () => {
    await pedido(CONTA_A, '2026-12-12', 10, null);
    await pedido(CONTA_A, '2026-12-12', 10, null);
    await db.query('select public.devolver_pedido($1::uuid, $2::date)', [CONTA_A, '2026-12-12']);
    expect((await db.query('select * from public.ler_uso($1::uuid, $2::date)', [CONTA_A, '2026-12-12'])).rows).toEqual([{ hoje: 1, mes: 1 }]);
    for (let i = 0; i < 3; i++) await db.query('select public.devolver_pedido($1::uuid, $2::date)', [CONTA_A, '2026-12-12']);
    expect((await db.query('select * from public.ler_uso($1::uuid, $2::date)', [CONTA_A, '2026-12-12'])).rows).toEqual([{ hoje: 0, mes: 0 }]);
  });

  it('ler_uso soma só o mês do dia pedido', async () => {
    await pedido(CONTA_A, '2026-11-30', null, null);
    await pedido(CONTA_A, '2026-12-01', null, null);
    await pedido(CONTA_A, '2026-12-02', null, null);
    expect((await db.query('select * from public.ler_uso($1::uuid, $2::date)', [CONTA_A, '2026-12-02'])).rows).toEqual([{ hoje: 1, mes: 2 }]);
    expect((await db.query('select * from public.ler_uso($1::uuid, $2::date)', [CONTA_B, '2026-12-02'])).rows).toEqual([{ hoje: 0, mes: 0 }]);
  });
});

describe('registrar_codigo', () => {
  const T0 = '2026-12-12T15:00:00Z';
  const aMais = (s: number) => new Date(Date.parse(T0) + s * 1000).toISOString();

  it('1 por minuto: o segundo pedido é barrado e diz quantos segundos esperar', async () => {
    expect(await codigo(['email:a'], T0)).toEqual({ permitido: true, motivo: null, espera: 0 });
    expect(await codigo(['email:a'], aMais(20))).toEqual({ permitido: false, motivo: 'minuto', espera: 40 });
    expect(await codigo(['email:a'], aMais(59))).toEqual({ permitido: false, motivo: 'minuto', espera: 1 });
    expect((await codigo(['email:a'], aMais(60))).permitido).toBe(true);
  });

  it('5 por hora: o sexto é barrado, e a espera é até o mais antigo da janela sair', async () => {
    for (let i = 0; i < 5; i++) expect((await codigo(['email:a'], aMais(i * 61))).permitido).toBe(true);
    // Cinco pedidos em 0, 61, 122, 183 e 244 s. O sexto, em 305 s, espera o primeiro sair da janela de 1 h.
    expect(await codigo(['email:a'], aMais(305))).toEqual({ permitido: false, motivo: 'hora', espera: 3600 - 305 });
    expect((await codigo(['email:a'], aMais(3600))).permitido).toBe(true);
  });

  it('cada chave tem a sua conta; um pedido barrado por uma chave não conta nas outras', async () => {
    expect((await codigo(['email:a', 'ip:1'], T0)).permitido).toBe(true);
    // Outro e-mail, mesmo IP: o IP já usou o minuto.
    expect(await codigo(['email:b', 'ip:1'], aMais(10))).toEqual({ permitido: false, motivo: 'minuto', espera: 50 });
    // O e-mail "b" não foi consumido pelo pedido barrado.
    expect((await codigo(['email:b', 'ip:2'], aMais(10))).permitido).toBe(true);
  });

  it('chaves repetidas na mesma chamada contam uma vez', async () => {
    await codigo(['email:a', 'email:a'], T0);
    const { rows } = await db.query<{ n: number }>('select count(*)::integer as n from public.tentativas_codigo');
    expect(rows[0]!.n).toBe(1);
  });

  it('apaga o que passou de 1 hora e guarda só a chave, nunca e-mail ou IP', async () => {
    await codigo(['a'.repeat(64)], T0);
    await codigo(['b'.repeat(64)], aMais(3700));
    const { rows } = await db.query<{ chave: string }>('select chave from public.tentativas_codigo');
    expect(rows).toEqual([{ chave: 'b'.repeat(64) }]);
  });
});

describe('falhas de login (registrar_falha_login, espera_login, limpar_falhas_login)', () => {
  const T0 = '2026-12-12T15:00:00Z';
  const aMais = (s: number) => new Date(Date.parse(T0) + s * 1000).toISOString();
  const chave = 'a'.repeat(64);
  const falha = async (k: string, agora: string, max = 5, janela = 900, bloqueio = 900) =>
    (await db.query<{ n: number }>('select public.registrar_falha_login($1, $2::timestamptz, $3, $4, $5) as n', [k, agora, max, janela, bloqueio])).rows[0]!.n;
  const espera = async (k: string, agora: string) =>
    (await db.query<{ n: number }>('select public.espera_login($1, $2::timestamptz) as n', [k, agora])).rows[0]!.n;

  it('a quinta falha dentro de 15 min bloqueia por 15 min; antes disso a chave segue livre', async () => {
    for (let i = 0; i < 4; i++) {
      expect(await falha(chave, aMais(i * 60))).toBe(0);
      expect(await espera(chave, aMais(i * 60))).toBe(0);
    }
    expect(await falha(chave, aMais(240))).toBe(900);
    expect(await espera(chave, aMais(240))).toBe(900);
    expect(await espera(chave, aMais(240 + 600))).toBe(300);
    expect(await espera(chave, aMais(240 + 900))).toBe(0);
  });

  it('chave bloqueada não conta mais falhas e devolve o que falta', async () => {
    for (let i = 0; i < 5; i++) await falha(chave, aMais(i));
    expect(await falha(chave, aMais(100))).toBe(900 - 96);
    expect(await falha(chave, aMais(500))).toBe(900 - 496);
    // O bloqueio não foi esticado pelas tentativas durante ele.
    expect(await espera(chave, aMais(4 + 900))).toBe(0);
  });

  it('passado o bloqueio, a contagem recomeça do zero', async () => {
    for (let i = 0; i < 5; i++) await falha(chave, aMais(i));
    const depois = 4 + 900;
    for (let i = 0; i < 4; i++) expect(await falha(chave, aMais(depois + i))).toBe(0);
    expect(await falha(chave, aMais(depois + 4))).toBe(900);
  });

  it('falhas espalhadas além da janela de 15 min não somam', async () => {
    for (let i = 0; i < 4; i++) expect(await falha(chave, aMais(i))).toBe(0);
    // A janela abriu em 0 s; aos 901 s ela vence e esta falha abre outra.
    for (let i = 0; i < 4; i++) expect(await falha(chave, aMais(901 + i))).toBe(0);
    expect(await espera(chave, aMais(905))).toBe(0);
  });

  it('cada chave tem a sua conta', async () => {
    for (let i = 0; i < 5; i++) await falha(chave, aMais(i));
    expect(await espera('b'.repeat(64), aMais(5))).toBe(0);
    expect(await falha('b'.repeat(64), aMais(5))).toBe(0);
  });

  it('acertar o código esquece as falhas', async () => {
    for (let i = 0; i < 4; i++) await falha(chave, aMais(i));
    await db.query('select public.limpar_falhas_login($1)', [chave]);
    expect((await db.query('select * from public.falhas_login')).rows).toHaveLength(0);
    for (let i = 0; i < 4; i++) expect(await falha(chave, aMais(10 + i))).toBe(0);
  });

  it('apaga o que passou de 1 hora sem bloqueio e guarda só a chave, nunca e-mail ou IP', async () => {
    await falha('c'.repeat(64), T0);
    await falha('d'.repeat(64), aMais(3700));
    const { rows } = await db.query<{ chave: string }>('select chave from public.falhas_login');
    expect(rows).toEqual([{ chave: 'd'.repeat(64) }]);
  });

  it('falhas em paralelo na mesma chave nunca passam do máximo sem bloquear', async () => {
    const resultados = await Promise.all(Array.from({ length: 8 }, (_, i) => falha(chave, aMais(i))));
    expect(resultados.filter((n) => n === 0)).toHaveLength(4);
    expect(await espera(chave, aMais(8))).toBeGreaterThan(0);
  });
});

describe('registrar_evento', () => {
  it('true na primeira vez, false nas seguintes; esquecer permite reenviar', async () => {
    const r = async (id: string) => (await db.query<{ registrar_evento: boolean }>('select public.registrar_evento($1)', [id])).rows[0]!.registrar_evento;
    expect(await r('evt_1')).toBe(true);
    expect(await r('evt_1')).toBe(false);
    expect(await r('evt_2')).toBe(true);
    await db.query('delete from public.eventos_pagamento where id = $1', ['evt_1']);
    expect(await r('evt_1')).toBe(true);
  });

  it('apaga eventos com mais de 30 dias', async () => {
    await db.query("insert into public.eventos_pagamento (id, recebido_em) values ('evt_velho', now() - interval '31 days')");
    await db.query('select public.registrar_evento($1)', ['evt_novo']);
    const { rows } = await db.query<{ id: string }>('select id from public.eventos_pagamento order by id');
    expect(rows).toEqual([{ id: 'evt_novo' }]);
  });
});

describe('segurança e apagar conta', () => {
  it('RLS ligado em todas as tabelas, e anon/authenticated não leem nem chamam nada', async () => {
    const { rows } = await db.query<{ relname: string; relrowsecurity: boolean }>(
      "select relname, relrowsecurity from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' order by relname",
    );
    expect(rows.map((l) => l.relname)).toEqual(['assinaturas', 'contas', 'eventos_pagamento', 'falhas_login', 'tentativas_codigo', 'uso_diario']);
    expect(rows.every((l) => l.relrowsecurity)).toBe(true);

    for (const papel of ['anon', 'authenticated']) {
      await db.exec(`set role ${papel}`);
      await expect(db.query('select * from public.contas')).rejects.toThrow(/permission denied/);
      await expect(db.query('select * from public.assinaturas')).rejects.toThrow(/permission denied/);
      await expect(db.query('select * from public.registrar_pedido($1::uuid, current_date, 10, null)', [CONTA_A])).rejects.toThrow(/permission denied/);
      await expect(db.query("select public.registrar_evento('evt_x')")).rejects.toThrow(/permission denied/);
      await expect(db.query('select * from public.falhas_login')).rejects.toThrow(/permission denied/);
      await expect(db.query("select public.registrar_falha_login('k', now(), 5, 900, 900)")).rejects.toThrow(/permission denied/);
      await expect(db.query("select public.espera_login('k', now())")).rejects.toThrow(/permission denied/);
      await expect(db.query("select public.limpar_falhas_login('k')")).rejects.toThrow(/permission denied/);
      await db.exec('reset role');
    }
  });

  it('o service_role chama as funções', async () => {
    await db.exec('set role service_role');
    expect((await pedido(CONTA_A, '2026-12-12', 10, null)).permitido).toBe(true);
    expect((await db.query('select public.registrar_falha_login($1, now(), 5, 900, 900) as n', ['k'])).rows[0]).toEqual({ n: 0 });
    await db.exec('reset role');
  });

  it('apagar o usuário no Auth apaga conta, assinaturas e uso (cascata)', async () => {
    await db.query(
      "insert into public.assinaturas (id, conta_id, plano, ciclo, status) values ('sub_1', $1, 'pro', 'mensal', 'ativa')",
      [CONTA_A],
    );
    await pedido(CONTA_A, '2026-12-12', 10, null);
    await pedido(CONTA_B, '2026-12-12', 10, null);
    await db.query('delete from auth.users where id = $1', [CONTA_A]);
    expect((await db.query('select * from public.contas')).rows).toHaveLength(1);
    expect((await db.query('select * from public.assinaturas')).rows).toHaveLength(0);
    expect((await db.query('select * from public.uso_diario')).rows).toHaveLength(1);
  });

  it('a assinatura recusa plano, ciclo e status fora do combinado', async () => {
    const inserir = (plano: string, ciclo: string, status: string) =>
      db.query('insert into public.assinaturas (id, conta_id, plano, ciclo, status) values ($1, $2, $3, $4, $5)', [`sub_${plano}${ciclo}${status}`, CONTA_A, plano, ciclo, status]);
    await expect(inserir('gratis', 'mensal', 'ativa')).rejects.toThrow();
    await expect(inserir('pro', 'semanal', 'ativa')).rejects.toThrow();
    await expect(inserir('pro', 'mensal', 'past_due')).rejects.toThrow();
    await expect(inserir('pro', 'mensal', 'atrasada')).resolves.toBeDefined();
  });
});
