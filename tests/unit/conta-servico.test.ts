import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SessaoGuardada } from '../../src/main/config';
import type { ClienteServidorLike } from '../../src/main/conta/cliente';
import { ESPERA_PAGAMENTO_MS, type ArmazemSessao, ServicoConta, avisoDeCancelamento, erroDaConta } from '../../src/main/conta/servico';
import { esquecerSegredos, sanitizar } from '../../src/main/tutor/sanitizar';
import type { EstadoConta } from '../../src/shared/conta';
import { assinatura, clienteFalso, conta, falha, http, ok, sessao, uso } from './ajuda-conta';

afterEach(() => esquecerSegredos());

const AGORA = Date.parse('2026-12-12T12:00:00.000Z');
const LONGE = '2026-12-12T13:00:00.000Z'; // vence daqui a 1 h
const PERTO = '2026-12-12T12:01:00.000Z'; // vence daqui a 1 min (dentro da margem de 2 min)
const guardada = (n: number, expiraEm = LONGE): SessaoGuardada => ({ ...sessao(n, expiraEm), email: 'ana@exemplo.com' });

function montar(op: { sessao?: SessaoGuardada | null; cliente?: Partial<ClienteServidorLike>; teste?: boolean; cofre?: boolean; local?: boolean } = {}) {
  let relogio = AGORA;
  let guardadaNoCofre: SessaoGuardada | null = op.sessao ?? null;
  const armazem: ArmazemSessao & { escritas: number; apagou: number } = {
    escritas: 0,
    apagou: 0,
    ler: () => guardadaNoCofre,
    guardar(s) {
      this.escritas += 1;
      if (op.cofre === false) return false;
      guardadaNoCofre = s;
      return true;
    },
    apagar() {
      this.apagou += 1;
      guardadaNoCofre = null;
    },
  };
  const cliente = clienteFalso(op.cliente);
  const abertas: string[] = [];
  const estados: EstadoConta[] = [];
  const logs: string[] = [];
  let teste = op.teste ?? false;
  const servico = new ServicoConta({
    cliente,
    armazem,
    tutorDeTeste: () => teste,
    abrirExterno: (url) => {
      abertas.push(url);
    },
    permitirUrlLocal: op.local ?? false,
    aoMudar: (e) => estados.push(e),
    agora: () => relogio,
    log: (l) => logs.push(l),
  });
  return {
    servico,
    cliente,
    armazem,
    abertas,
    estados,
    logs,
    cofre: () => guardadaNoCofre,
    avancar: (ms: number) => (relogio += ms),
    definirTeste: (v: boolean) => (teste = v),
  };
}

describe('ServicoConta: entrar', () => {
  it('entra com o código, guarda a sessão e avisa as telas', async () => {
    const m = montar({ cliente: { entrar: () => Promise.resolve(ok({ sessao: sessao(1, LONGE), conta: conta() })) } });
    const r = await m.servico.entrar(' ana@exemplo.com ', '123 456');
    expect(r.ok).toBe(true);
    expect(m.servico.estado()).toMatchObject({ modo: 'conta', logada: true, email: 'ana@exemplo.com', sessaoGuardada: true });
    expect(m.cofre()?.tokenRenovacao).toBe(sessao(1, LONGE).tokenRenovacao);
    expect(m.estados.at(-1)?.logada).toBe(true);
  });

  it('o estado que vai para as telas não carrega token', async () => {
    const m = montar({ cliente: { entrar: () => Promise.resolve(ok({ sessao: sessao(1, LONGE), conta: conta() })) } });
    await m.servico.entrar('ana@exemplo.com', '123456');
    const texto = JSON.stringify([m.servico.estado(), ...m.estados]);
    expect(texto).not.toContain('acesso-teste');
    expect(texto).not.toContain('renovacao-teste');
  });

  it('mascara os tokens nos logs', async () => {
    const m = montar({ cliente: { entrar: () => Promise.resolve(ok({ sessao: sessao(7, LONGE), conta: conta() })) } });
    await m.servico.entrar('ana@exemplo.com', '123456');
    expect(sanitizar(`erro com ${sessao(7, LONGE).tokenAcesso} e ${sessao(7, LONGE).tokenRenovacao}`)).toBe('erro com *** e ***');
  });

  it('confere e-mail e código antes de falar com o servidor', async () => {
    const m = montar();
    expect(await m.servico.pedirCodigo('sem-arroba')).toMatchObject({ ok: false, erro: { codigo: 'entrada-invalida' } });
    expect(await m.servico.entrar('ana@exemplo.com', '12')).toMatchObject({ ok: false, erro: { codigo: 'codigo-invalido' } });
    expect(await m.servico.entrar('x', '123456')).toMatchObject({ ok: false, erro: { codigo: 'entrada-invalida' } });
    expect(m.cliente.chamadas).toEqual([]);
  });

  it('pede o código pelo servidor e repassa o erro dele quando o código não vale', async () => {
    const m = montar({
      cliente: { entrar: () => Promise.resolve(falha({ tipo: 'http', status: 400, codigo: 'codigo_invalido', mensagem: 'Código errado ou vencido.' })) },
    });
    expect(await m.servico.pedirCodigo('ana@exemplo.com')).toEqual({ ok: true });
    expect(await m.servico.entrar('ana@exemplo.com', '123456')).toEqual({
      ok: false,
      erro: { codigo: 'codigo-invalido', mensagem: 'Código errado ou vencido.', tentarDeNovo: false },
    });
    expect(m.servico.logada()).toBe(false);
  });

  it('sem cofre no sistema o login vale só até fechar o app, e a tela é avisada', async () => {
    const m = montar({ cofre: false, cliente: { entrar: () => Promise.resolve(ok({ sessao: sessao(1, LONGE), conta: conta() })) } });
    await m.servico.entrar('ana@exemplo.com', '123456');
    expect(m.servico.estado()).toMatchObject({ logada: true, sessaoGuardada: false });
  });

  it('começa logada quando há sessão guardada e relê a conta ao iniciar', async () => {
    const lida = vi.fn(() => Promise.resolve(ok(conta({ plano: 'pro' }))));
    const m = montar({ sessao: guardada(1), cliente: { conta: lida } });
    expect(m.servico.estado()).toMatchObject({ modo: 'conta', logada: true, email: 'ana@exemplo.com', conta: null });
    m.servico.iniciar();
    await vi.waitFor(() => expect(m.servico.estado().conta?.plano).toBe('pro'));
    expect(lida).toHaveBeenCalledWith(guardada(1).tokenAcesso);
  });
});

describe('ServicoConta: renovação do token', () => {
  it('renova antes de pedir quando o token vence em menos de 2 minutos', async () => {
    const renovar = vi.fn(() => Promise.resolve(ok(sessao(2, LONGE))));
    const lida = vi.fn(() => Promise.resolve(ok(conta())));
    const m = montar({ sessao: guardada(1, PERTO), cliente: { renovar, conta: lida } });
    await m.servico.atualizar();
    expect(renovar).toHaveBeenCalledWith(sessao(1, PERTO).tokenRenovacao);
    expect(lida).toHaveBeenCalledWith(sessao(2, LONGE).tokenAcesso);
    // a sessão nova foi para o cofre, mantendo o e-mail
    expect(m.cofre()).toEqual({ ...sessao(2, LONGE), email: 'ana@exemplo.com' });
  });

  it('não renova um token que ainda tem tempo', async () => {
    const renovar = vi.fn();
    const m = montar({ sessao: guardada(1), cliente: { renovar } });
    await m.servico.atualizar();
    expect(renovar).not.toHaveBeenCalled();
  });

  it('várias chamadas ao mesmo tempo renovam uma vez só', async () => {
    let soltar: (v: ReturnType<typeof ok<ReturnType<typeof sessao>>>) => void = () => undefined;
    const renovar = vi.fn(() => new Promise<ReturnType<typeof ok<ReturnType<typeof sessao>>>>((r) => (soltar = r)));
    const explicar = vi.fn(() => Promise.resolve(ok({ resposta: {}, uso: uso() })));
    const m = montar({ sessao: guardada(1, PERTO), cliente: { renovar, explicar } });
    const tres = [1, 2, 3].map(() => m.servico.chamar((c, t) => c.explicar(t, 'oi')));
    await vi.waitFor(() => expect(renovar).toHaveBeenCalledTimes(1));
    soltar(ok(sessao(2, LONGE)));
    await Promise.all(tres);
    expect(renovar).toHaveBeenCalledTimes(1);
    expect(explicar).toHaveBeenCalledTimes(3);
    for (const [token] of explicar.mock.calls as unknown as Array<[string, string]>) expect(token).toBe(sessao(2, LONGE).tokenAcesso);
  });

  it('num 401 renova e tenta de novo uma vez', async () => {
    let n = 0;
    const lida = vi.fn((_token: string) => {
      n += 1;
      return Promise.resolve(n === 1 ? falha<ReturnType<typeof conta>>(http(401, 'nao_autenticado')) : ok(conta({ plano: 'pro' })));
    });
    const renovar = vi.fn(() => Promise.resolve(ok(sessao(2, LONGE))));
    const m = montar({ sessao: guardada(1), cliente: { conta: lida, renovar } });
    const estado = await m.servico.atualizar();
    expect(estado.conta?.plano).toBe('pro');
    expect(renovar).toHaveBeenCalledTimes(1);
    expect(lida.mock.calls.map((c) => c[0])).toEqual([sessao(1, LONGE).tokenAcesso, sessao(2, LONGE).tokenAcesso]);
  });

  it('se o token renovado também é recusado, encerra a sessão e não insiste', async () => {
    const lida = vi.fn(() => Promise.resolve(falha<ReturnType<typeof conta>>(http(401, 'nao_autenticado'))));
    const m = montar({ sessao: guardada(1), cliente: { conta: lida, renovar: () => Promise.resolve(ok(sessao(2, LONGE))) } });
    const r = await m.servico.chamar((c, t) => c.conta(t));
    expect(r).toEqual({ ok: false, falha: { tipo: 'sessao-vencida' } });
    expect(lida).toHaveBeenCalledTimes(2);
    expect(m.servico.logada()).toBe(false);
    expect(m.armazem.apagou).toBe(1);
  });

  it('renovação recusada pelo servidor: encerra a sessão (precisa entrar de novo)', async () => {
    const m = montar({ sessao: guardada(1, PERTO), cliente: { renovar: () => Promise.resolve(falha(http(401, 'nao_autenticado'))) } });
    const r = await m.servico.chamar((c, t) => c.conta(t));
    expect(r).toEqual({ ok: false, falha: { tipo: 'sessao-vencida' } });
    expect(m.servico.estado()).toMatchObject({ logada: false, modo: 'sem-conta' });
    expect(m.cofre()).toBeNull();
  });

  it.each([
    ['sem rede', falha({ tipo: 'rede' as const })],
    ['servidor fora do ar', falha(http(503, 'indisponivel'))],
  ])('renovação que falha por %s não derruba o login', async (_nome, resultado) => {
    const m = montar({ sessao: guardada(1, PERTO), cliente: { renovar: () => Promise.resolve(resultado) } });
    const r = await m.servico.chamar((c, t) => c.conta(t));
    expect(r.ok).toBe(false);
    expect(m.servico.logada()).toBe(true);
    expect(m.cofre()).not.toBeNull();
  });

  it('sem sessão, nenhuma chamada autenticada sai', async () => {
    const m = montar();
    expect(await m.servico.chamar((c, t) => c.conta(t))).toEqual({ ok: false, falha: { tipo: 'sem-sessao' } });
    expect(m.cliente.chamadas).toEqual([]);
  });
});

describe('ServicoConta: sair', () => {
  it('sai na hora, avisa o servidor com o token e apaga o cofre', async () => {
    const sair = vi.fn(() => Promise.resolve(ok(undefined)));
    const m = montar({ sessao: guardada(1), cliente: { sair } });
    const estado = await m.servico.sair();
    expect(estado).toMatchObject({ logada: false, modo: 'sem-conta', conta: null, email: null });
    expect(sair).toHaveBeenCalledWith(sessao(1, LONGE).tokenAcesso);
    expect(m.cofre()).toBeNull();
  });

  it('sai mesmo quando o servidor falha ou não responde', async () => {
    const m = montar({ sessao: guardada(1), cliente: { sair: () => Promise.reject(new Error('rede caiu')) } });
    await expect(m.servico.sair()).resolves.toMatchObject({ logada: false });
    expect(m.cofre()).toBeNull();
    expect(m.logs.join('\n')).toContain('não consegui avisar o servidor');
  });

  it('com o token de acesso vencido, renova só para conseguir invalidar a sessão no servidor', async () => {
    const sair = vi.fn(() => Promise.resolve(ok(undefined)));
    const m = montar({ sessao: guardada(1, '2026-12-12T11:00:00.000Z'), cliente: { renovar: () => Promise.resolve(ok(sessao(2, LONGE))), sair } });
    await m.servico.sair();
    expect(sair).toHaveBeenCalledWith(sessao(2, LONGE).tokenAcesso);
  });

  it('sair sem estar logada não faz nada', async () => {
    const m = montar();
    await m.servico.sair();
    expect(m.cliente.chamadas).toEqual([]);
  });
});

describe('ServicoConta: excluir a conta', () => {
  it('apaga no servidor, tira a sessão do cofre e volta para "precisa entrar"', async () => {
    const excluir = vi.fn(() => Promise.resolve(ok(undefined)));
    const m = montar({ sessao: guardada(1), cliente: { excluir } });
    await m.servico.atualizar();
    expect(m.servico.estado()).toMatchObject({ logada: true, modo: 'conta' });

    const r = await m.servico.excluir();
    expect(r).toMatchObject({ ok: true, estado: { logada: false, modo: 'sem-conta', email: null, conta: null, aguardandoPagamento: false } });
    expect(excluir).toHaveBeenCalledWith(sessao(1, LONGE).tokenAcesso);
    expect(m.cofre()).toBeNull();
    expect(m.servico.estado()).toMatchObject({ logada: false, modo: 'sem-conta' });
    // a conta já não existe: não há "sair" para avisar o servidor
    expect(m.cliente.chamadas.some((c) => c.startsWith('sair:'))).toBe(false);
  });

  it('avisa as telas que a conta mudou', async () => {
    const m = montar({ sessao: guardada(1) });
    await m.servico.atualizar();
    m.estados.length = 0;
    await m.servico.excluir();
    expect(m.estados.at(-1)).toMatchObject({ logada: false, modo: 'sem-conta' });
  });

  it('se o servidor falhar, a sessão fica no cofre e a pessoa pode tentar de novo', async () => {
    let resposta: ReturnType<typeof falha<void>> | ReturnType<typeof ok<void>> = falha({ tipo: 'rede' });
    const m = montar({ sessao: guardada(1), cliente: { excluir: () => Promise.resolve(resposta) } });
    const r = await m.servico.excluir();
    expect(r).toMatchObject({ ok: false, erro: { codigo: 'rede', tentarDeNovo: true } });
    expect(m.cofre()).not.toBeNull();
    expect(m.servico.logada()).toBe(true);

    resposta = ok(undefined);
    expect(await m.servico.excluir()).toMatchObject({ ok: true });
    expect(m.cofre()).toBeNull();
  });

  it('erro do servidor (503) mantém a sessão', async () => {
    const m = montar({ sessao: guardada(1), cliente: { excluir: () => Promise.resolve(falha(http(503, 'indisponivel'))) } });
    expect(await m.servico.excluir()).toMatchObject({ ok: false, erro: { codigo: 'indisponivel' } });
    expect(m.servico.logada()).toBe(true);
  });

  it('sem login não há o que excluir e nada vai para a rede', async () => {
    const m = montar();
    expect(await m.servico.excluir()).toMatchObject({ ok: false, erro: { codigo: 'nao-logada' } });
    expect(m.cliente.chamadas).toEqual([]);
  });

  it('com a sessão vencida de vez, termina deslogada e a conta não é tocada', async () => {
    const excluir = vi.fn(() => Promise.resolve(falha<void>(http(401, 'nao_autenticado'))));
    const m = montar({
      sessao: guardada(1),
      cliente: { excluir, renovar: () => Promise.resolve(falha(http(401, 'nao_autenticado'))) },
    });
    const r = await m.servico.excluir();
    expect(r).toMatchObject({ ok: false, erro: { codigo: 'nao-logada' } });
    expect(m.cofre()).toBeNull();
  });

  it('marca que a sessão acabou sozinha quando a renovação é recusada, e limpa ao entrar de novo', async () => {
    const m = montar({
      sessao: guardada(1, '2026-12-12T11:00:00.000Z'),
      cliente: {
        renovar: () => Promise.resolve(falha(http(401, 'nao_autenticado'))),
        entrar: () => Promise.resolve(ok({ sessao: sessao(3, LONGE), conta: conta() })),
      },
    });
    expect(m.servico.estado().sessaoAcabou).toBe(false);
    await m.servico.atualizar();
    expect(m.servico.estado()).toMatchObject({ logada: false, sessaoAcabou: true });
    expect(m.estados.at(-1)).toMatchObject({ logada: false, sessaoAcabou: true });

    await m.servico.entrar('ana@exemplo.com', '123456');
    expect(m.servico.estado()).toMatchObject({ logada: true, sessaoAcabou: false });
  });

  it('sair e excluir a conta não contam como sessão que acabou', async () => {
    const a = montar({ sessao: guardada(1) });
    await a.servico.sair();
    expect(a.servico.estado().sessaoAcabou).toBe(false);

    const b = montar({ sessao: guardada(1), cliente: { excluir: () => Promise.resolve(ok(undefined)) } });
    await b.servico.excluir();
    expect(b.servico.estado().sessaoAcabou).toBe(false);
  });

  it('renova o token antes se ele está para vencer', async () => {
    const excluir = vi.fn(() => Promise.resolve(ok(undefined)));
    const m = montar({
      sessao: guardada(1, '2026-12-12T11:00:00.000Z'),
      cliente: { renovar: () => Promise.resolve(ok(sessao(2, LONGE))), excluir },
    });
    await m.servico.excluir();
    expect(excluir).toHaveBeenCalledWith(sessao(2, LONGE).tokenAcesso);
  });
});

describe('ServicoConta: conta e uso', () => {
  it('atualizar lê o plano e o uso; falha deixa os números marcados como velhos', async () => {
    let resposta: ReturnType<typeof ok<ReturnType<typeof conta>>> | ReturnType<typeof falha<ReturnType<typeof conta>>> = ok(conta({ plano: 'pro' }));
    const m = montar({ sessao: guardada(1), cliente: { conta: () => Promise.resolve(resposta) } });
    expect((await m.servico.atualizar()).desatualizada).toBe(false);
    resposta = falha({ tipo: 'rede' });
    const velho = await m.servico.atualizar();
    expect(velho).toMatchObject({ desatualizada: true });
    expect(velho.conta?.plano).toBe('pro');
  });

  it('atualizações ao mesmo tempo viram uma só', async () => {
    const lida = vi.fn(() => Promise.resolve(ok(conta())));
    const m = montar({ sessao: guardada(1), cliente: { conta: lida } });
    await Promise.all([m.servico.atualizar(), m.servico.atualizar(), m.servico.atualizar()]);
    expect(lida).toHaveBeenCalledTimes(1);
  });

  it('cada resposta do tutor atualiza o uso; sem conta lida ainda, dispara a leitura', async () => {
    const lida = vi.fn(() => Promise.resolve(ok(conta())));
    const m = montar({ sessao: guardada(1), cliente: { conta: lida } });
    m.servico.aplicarUso(uso({ hoje: 5 }));
    await vi.waitFor(() => expect(lida).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(m.servico.estado().conta).not.toBeNull());
    m.servico.aplicarUso(uso({ hoje: 6 }));
    expect(m.servico.estado().conta?.uso.hoje).toBe(6);
    expect(lida).toHaveBeenCalledTimes(1);
  });

  it('avisa as telas só quando o estado muda de verdade', async () => {
    const m = montar({ sessao: guardada(1), cliente: { conta: () => Promise.resolve(ok(conta())) } });
    await m.servico.atualizar();
    const antes = m.estados.length;
    await m.servico.atualizar();
    expect(m.estados.length).toBe(antes);
    m.servico.aplicarUso(uso({ hoje: 9 }));
    expect(m.estados.length).toBe(antes + 1);
  });

  it('o modo: com login é "conta"; sem login é "sem-conta", ou "teste" só com o tutor falso de teste ou dev', () => {
    const logada = montar({ sessao: guardada(1) });
    expect(logada.servico.estado()).toMatchObject({ modo: 'conta', logada: true });
    // o tutor falso não esconde a conta: com login o modo segue sendo "conta"
    logada.definirTeste(true);
    expect(logada.servico.estado().modo).toBe('conta');

    const sem = montar();
    expect(sem.servico.estado()).toMatchObject({ modo: 'sem-conta', logada: false });
    sem.definirTeste(true);
    expect(sem.servico.estado()).toMatchObject({ modo: 'teste', logada: false });
  });

  it('nenhum modo é "chave-propria": o app não tem mais chave própria do tutor', () => {
    for (const teste of [false, true]) {
      for (const sessao of [null, guardada(1)]) {
        expect(montar({ sessao, teste }).servico.estado().modo).not.toBe('chave-propria');
      }
    }
  });
});

describe('ServicoConta: assinatura', () => {
  it('assinar pede a página de pagamento e abre no navegador', async () => {
    const checkout = vi.fn(() => Promise.resolve(ok('https://checkout.stripe.com/c/pay/cs_1')));
    const m = montar({ sessao: guardada(1), cliente: { checkout } });
    expect(await m.servico.assinar('fluente', 'anual')).toEqual({ ok: true });
    expect(checkout).toHaveBeenCalledWith(sessao(1, LONGE).tokenAcesso, 'fluente', 'anual');
    expect(m.abertas).toEqual(['https://checkout.stripe.com/c/pay/cs_1']);
    expect(m.servico.estado().aguardandoPagamento).toBe(true);
  });

  it.each([
    ['http fora da máquina', 'http://checkout.exemplo.com/x'],
    ['http em localhost em produção', 'http://localhost:4000/pagar'],
    ['javascript:', 'javascript:alert(1)'],
    ['file:', 'file:///etc/passwd'],
    ['com usuário e senha', 'https://usuario:senha@checkout.stripe.com/x'],
    ['texto solto', 'isto não é endereço'],
  ])('não abre a página de pagamento quando é %s', async (_nome, url) => {
    const m = montar({ sessao: guardada(1), cliente: { checkout: () => Promise.resolve(ok(url)) } });
    const r = await m.servico.assinar('pro', 'mensal');
    expect(r).toMatchObject({ ok: false, erro: { codigo: 'url-invalida' } });
    expect(m.abertas).toEqual([]);
    expect(m.servico.estado().aguardandoPagamento).toBe(false);
  });

  it('em desenvolvimento e teste aceita http em localhost', async () => {
    const m = montar({ sessao: guardada(1), local: true, cliente: { checkout: () => Promise.resolve(ok('http://127.0.0.1:4010/pagar?x=1')) } });
    expect(await m.servico.assinar('pro', 'mensal')).toEqual({ ok: true });
    expect(m.abertas).toEqual(['http://127.0.0.1:4010/pagar?x=1']);
  });

  it('assinar sem login pede para entrar', async () => {
    const m = montar();
    expect(await m.servico.assinar('pro', 'mensal')).toMatchObject({ ok: false, erro: { codigo: 'nao-logada' } });
  });

  it('o gerenciar abre o portal da assinatura com a mesma regra de https', async () => {
    const m = montar({ sessao: guardada(1) });
    expect(await m.servico.gerenciar()).toEqual({ ok: true });
    expect(m.abertas).toEqual(['https://billing.stripe.com/p/session/teste']);
    const ruim = montar({ sessao: guardada(1), cliente: { portal: () => Promise.resolve(ok('http://billing.exemplo.com/x')) } });
    expect(await ruim.servico.gerenciar()).toMatchObject({ ok: false, erro: { codigo: 'url-invalida' } });
    expect(ruim.abertas).toEqual([]);
  });

  it('ao voltar o foco depois de pagar relê a conta; com o plano novo, para de esperar', async () => {
    let plano: 'gratis' | 'pro' = 'gratis';
    const lida = vi.fn(() => Promise.resolve(ok(conta({ plano }))));
    const m = montar({ sessao: guardada(1), cliente: { conta: lida } });
    await m.servico.atualizar();
    lida.mockClear();
    await m.servico.aoVoltarFoco();
    expect(lida).not.toHaveBeenCalled(); // não estava esperando pagamento

    await m.servico.assinar('pro', 'mensal');
    await m.servico.aoVoltarFoco();
    expect(lida).toHaveBeenCalledTimes(1);
    expect(m.servico.estado().aguardandoPagamento).toBe(true); // ainda grátis: continua esperando

    plano = 'pro';
    await m.servico.aoVoltarFoco();
    expect(m.servico.estado()).toMatchObject({ aguardandoPagamento: false });
    expect(m.servico.estado().conta?.plano).toBe('pro');
  });

  it('desiste de esperar o pagamento depois de 30 minutos', async () => {
    const m = montar({ sessao: guardada(1) });
    await m.servico.assinar('pro', 'mensal');
    m.avancar(ESPERA_PAGAMENTO_MS + 1000);
    expect(m.servico.estado().aguardandoPagamento).toBe(false);
  });

  it('cancelar diz até quando o acesso continua e relê a conta', async () => {
    const lida = vi.fn(() => Promise.resolve(ok(conta({ plano: 'pro', assinatura: assinatura({ status: 'cancelada' }) }))));
    const m = montar({
      sessao: guardada(1),
      cliente: { cancelar: () => Promise.resolve(ok(assinatura({ status: 'cancelada', ateEm: '2027-01-12T12:00:00.000Z' }))), conta: lida },
    });
    const r = await m.servico.cancelar();
    expect(r).toMatchObject({ ok: true, aviso: 'Assinatura cancelada. Você continua no plano Pro até 12 de janeiro de 2027.' });
    expect(lida).toHaveBeenCalled();
    expect(m.servico.estado().conta?.assinatura?.status).toBe('cancelada');
  });

  it('cancelar sem assinatura devolve o erro do servidor', async () => {
    const m = montar({ sessao: guardada(1), cliente: { cancelar: () => Promise.resolve(falha(http(404, 'sem_assinatura', { mensagem: 'Você não tem assinatura ativa.' }))) } });
    expect(await m.servico.cancelar()).toEqual({
      ok: false,
      erro: { codigo: 'sem-assinatura', mensagem: 'Você não tem assinatura ativa.', tentarDeNovo: false },
    });
  });
});

describe('avisoDeCancelamento e erroDaConta', () => {
  it('monta o aviso com o plano e a data, ou sem data', () => {
    expect(avisoDeCancelamento('fluente', '2027-03-01T03:00:00.000Z')).toBe('Assinatura cancelada. Você continua no plano Fluente até 1 de março de 2027.');
    expect(avisoDeCancelamento('pro', null)).toBe('Assinatura cancelada. Você continua no plano Pro até o fim do período já pago.');
    expect(avisoDeCancelamento('pro', 'lixo')).toContain('até o fim do período já pago');
  });

  it('traduz as falhas para o que a tela mostra', () => {
    expect(erroDaConta({ tipo: 'rede' })).toMatchObject({ codigo: 'rede', tentarDeNovo: true });
    expect(erroDaConta({ tipo: 'timeout' })).toMatchObject({ codigo: 'timeout', tentarDeNovo: true });
    expect(erroDaConta({ tipo: 'formato' })).toMatchObject({ codigo: 'indisponivel' });
    expect(erroDaConta({ tipo: 'sem-sessao' })).toMatchObject({ codigo: 'nao-logada', tentarDeNovo: false });
    expect(erroDaConta(http(429, 'muitas_tentativas', { esperarSegundos: 45 }))).toMatchObject({ codigo: 'muitas-tentativas', esperarSegundos: 45 });
    expect(erroDaConta(http(429, 'muitas_tentativas'))).toMatchObject({ esperarSegundos: 60 });
    expect(erroDaConta(http(503, 'indisponivel'))).toMatchObject({ codigo: 'indisponivel', tentarDeNovo: true });
  });
});
