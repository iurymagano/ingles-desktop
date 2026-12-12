import { describe, expect, it } from 'vitest';
import type { ErroServidor, RespostaExcluirConta } from '../src/app-compartilhado';
import { ROTAS } from '../src/app-compartilhado';
import { assinarComId, chamar, conta, entrar, entregar, json, montar } from './ajudas';

const CAMINHO = ROTAS.excluirConta.caminho;
const excluir = (t: ReturnType<typeof montar>, token?: string) => chamar(t.app, 'DELETE', CAMINHO, token ? { token } : {});

describe('DELETE /v1/conta (excluir a conta)', () => {
  it('o contrato diz DELETE em /v1/conta, autenticada', () => {
    expect(ROTAS.excluirConta).toEqual({ metodo: 'DELETE', caminho: '/v1/conta', autenticada: true });
  });

  it('sem login: 401 e nada é apagado', async () => {
    const t = montar();
    const { sessao } = await entrar(t.app);
    const r = await excluir(t);
    expect(r.status).toBe(401);
    expect((await json<ErroServidor>(r)).erro.codigo).toBe('nao_autenticado');
    expect((await conta(t.app, sessao.tokenAcesso)).email).toBe('pessoa@exemplo.com');
  });

  it('conta grátis: responde {excluida: true} e a sessão deixa de valer', async () => {
    const t = montar();
    const { sessao } = await entrar(t.app);
    const r = await excluir(t, sessao.tokenAcesso);
    expect(r.status).toBe(200);
    expect(await json<RespostaExcluirConta>(r)).toEqual({ excluida: true });

    const depois = await chamar(t.app, 'GET', '/v1/conta', { token: sessao.tokenAcesso });
    expect(depois.status).toBe(401);
    const renovar = await chamar(t.app, 'POST', '/v1/auth/renovar', { corpo: { tokenRenovacao: sessao.tokenRenovacao } });
    expect(renovar.status).toBe(401);
  });

  it('apaga a conta, as assinaturas e os contadores do banco', async () => {
    const t = montar();
    const { sessao } = await entrar(t.app);
    const pago = await assinarComId(t, sessao.tokenAcesso);
    expect(pago.conta.plano).toBe('pro');
    await chamar(t.app, 'POST', '/v1/tutor/explicar', { token: sessao.tokenAcesso, corpo: { texto: 'hello' } });
    const id = (await t.auth.validar(sessao.tokenAcesso))?.id ?? '';
    expect(await t.banco.buscarConta(id)).not.toBeNull();
    expect((await t.banco.lerUso(id, '2026-12-12')).hoje).toBe(1);

    expect((await excluir(t, sessao.tokenAcesso)).status).toBe(200);

    expect(await t.banco.buscarConta(id)).toBeNull();
    expect(await t.banco.listarAssinaturas(id)).toEqual([]);
    expect(await t.banco.lerUso(id, '2026-12-12')).toEqual({ hoje: 0, mes: 0 });
  });

  it('cancela na hora a assinatura da Stripe, sem esperar o fim do período', async () => {
    const t = montar();
    const { sessao } = await entrar(t.app);
    const { subId } = await assinarComId(t, sessao.tokenAcesso, 'fluente', 'anual');

    expect((await excluir(t, sessao.tokenAcesso)).status).toBe(200);

    // Cancelada de vez (não "cancelar no fim do período"): a Stripe não cobra mais nada.
    const sub = await t.stripe.subscriptions.retrieve(subId);
    expect(sub.status).toBe('canceled');
    expect(sub.cancel_at_period_end).toBe(false);
  });

  it('o aviso de cancelamento que a Stripe manda depois é aceito e ignorado (a conta já não existe)', async () => {
    const t = montar();
    const { sessao } = await entrar(t.app);
    const { subId } = await assinarComId(t, sessao.tokenAcesso);
    await excluir(t, sessao.tokenAcesso);

    const r = await entregar(t, t.stripe.encerrar(subId));
    expect(r.status).toBe(200);
    expect(t.linhasDeLog.some((l) => l.includes('webhook_sem_conta'))).toBe(true);
  });

  it('fecha a página de pagamento que ficou aberta: pagar depois não cria assinatura', async () => {
    const t = montar();
    const { sessao } = await entrar(t.app);
    const checkout = await chamar(t.app, 'POST', '/v1/assinatura/checkout', { token: sessao.tokenAcesso, corpo: { plano: 'pro', ciclo: 'mensal' } });
    const { url } = await json<{ url: string }>(checkout);

    expect((await excluir(t, sessao.tokenAcesso)).status).toBe(200);

    const pagar = await t.app.request(new URL(url).pathname);
    expect(pagar.status).toBe(404);
  });

  it('se a Stripe falha, a conta NÃO é apagada e dá para tentar de novo', async () => {
    const t = montar();
    const { sessao } = await entrar(t.app);
    await assinarComId(t, sessao.tokenAcesso);
    const cancelar = t.stripe.subscriptions.cancel;
    t.stripe.subscriptions.cancel = async () => {
      throw Object.assign(new Error('rede fora do ar'), { statusCode: 500 });
    };

    const falha = await excluir(t, sessao.tokenAcesso);
    expect(falha.status).toBe(503);
    expect((await json<ErroServidor>(falha)).erro.codigo).toBe('indisponivel');
    // A conta segue de pé, com o plano pago.
    expect((await conta(t.app, sessao.tokenAcesso)).plano).toBe('pro');

    t.stripe.subscriptions.cancel = cancelar;
    expect((await excluir(t, sessao.tokenAcesso)).status).toBe(200);
  });

  it('repetir depois de pronto não reabre nada: a sessão antiga já é 401', async () => {
    const t = montar();
    const { sessao } = await entrar(t.app);
    expect((await excluir(t, sessao.tokenAcesso)).status).toBe(200);
    expect((await excluir(t, sessao.tokenAcesso)).status).toBe(401);
  });

  it('entrar de novo com o mesmo e-mail abre uma conta nova, no Grátis e zerada', async () => {
    const t = montar();
    const { sessao } = await entrar(t.app);
    await assinarComId(t, sessao.tokenAcesso);
    await excluir(t, sessao.tokenAcesso);

    const nova = await entrar(t.app);
    expect(nova.conta.plano).toBe('gratis');
    expect(nova.conta.assinatura).toBeNull();
    expect(nova.conta.uso.hoje).toBe(0);
  });

  it('o log registra a exclusão sem e-mail nem identificador', async () => {
    const t = montar();
    const { sessao } = await entrar(t.app, 'quem.sou.eu@exemplo.com');
    await assinarComId(t, sessao.tokenAcesso);
    await excluir(t, sessao.tokenAcesso);

    const linha = t.linhasDeLog.find((l) => l.includes('conta_excluida'));
    expect(linha).toBeDefined();
    expect(JSON.parse(linha as string)).toEqual({ nivel: 'info', evento: 'conta_excluida', assinaturasCanceladas: 1 });
    expect(t.linhasDeLog.join('\n')).not.toContain('quem.sou.eu');
  });
});
