import { describe, expect, it } from 'vitest';
import type { ErroServidor } from '../src/app-compartilhado';
import { JANELA_CORRIDA_MS } from '../src/servicos/assinaturas';
import { MINUTO, assinarComId, chamar, conta, entrar, entregar, json, montar } from './ajudas';

/** Uma conta paga e o que precisa para mexer na conta "por baixo": id, e-mail e a assinatura na Stripe. */
async function contaPaga() {
  const t = montar();
  const { sessao } = await entrar(t.app);
  const usuario = (await t.auth.validar(sessao.tokenAcesso))!;
  const { subId } = await assinarComId(t, sessao.tokenAcesso);
  return { t, token: sessao.tokenAcesso, usuario, subId };
}

const idDoAviso = (corpo: string): string => (JSON.parse(corpo) as { id: string }).id;

describe('aviso de assinatura quando a conta não existe', () => {
  it('conta excluída: o aviso de cancelamento é ignorado (200), mesmo recente, e não fica marcado como processado', async () => {
    const { t, token, subId } = await contaPaga();
    expect((await chamar(t.app, 'DELETE', '/v1/conta', { token })).status).toBe(200);

    const aviso = t.stripe.encerrar(subId);
    const r = await entregar(t, aviso);
    expect(r.status).toBe(200);
    expect(await json(r)).toEqual({ recebido: true, ignorado: true });
    expect(t.linhasDeLog.some((l) => l.includes('webhook_sem_conta') && l.includes('"resultado":"ignorada"'))).toBe(true);
    // Não bloqueia depois: o id do evento está livre.
    expect(await t.banco.registrarEvento(idDoAviso(aviso.corpo))).toBe(true);
  });

  it('corrida: aviso recente de assinatura viva, conta ainda ausente -> 503 para a Stripe repetir; quando a conta aparece, o reenvio é aplicado', async () => {
    const { t, token, usuario, subId } = await contaPaga();
    await t.banco.excluirConta(usuario.id); // some só do banco; a assinatura segue viva na Stripe

    const aviso = t.stripe.falharPagamento(subId);
    const primeira = await entregar(t, aviso);
    expect(primeira.status).toBe(503);
    expect((await json<ErroServidor>(primeira)).erro.codigo).toBe('indisponivel');
    expect(t.linhasDeLog.some((l) => l.includes('webhook_sem_conta') && l.includes('"resultado":"repetir"'))).toBe(true);

    // A conta passa a existir (primeiro login depois da corrida). A Stripe reenvia o mesmo aviso.
    await t.banco.garantirConta(usuario.id, usuario.email);
    const reenvio = await entregar(t, aviso);
    expect(reenvio.status).toBe(200);
    expect(await json(reenvio)).toEqual({ recebido: true });
    expect((await conta(t.app, token)).assinatura?.status).toBe('atrasada');
  });

  it('o aviso fica velho (passou a janela da corrida) e a conta segue ausente: ignorado (200), sem mexer em nada', async () => {
    const { t, usuario, subId } = await contaPaga();
    await t.banco.excluirConta(usuario.id);

    const aviso = t.stripe.falharPagamento(subId);
    t.relogio.avancar(JANELA_CORRIDA_MS + MINUTO);
    const r = await entregar(t, aviso);
    expect(r.status).toBe(200);
    expect(await json(r)).toEqual({ recebido: true, ignorado: true });
    expect(await t.banco.listarAssinaturas(usuario.id)).toEqual([]);
    expect(await t.banco.registrarEvento(idDoAviso(aviso.corpo))).toBe(true);
  });

  it('só um minuto antes do fim da janela ainda pede para repetir', async () => {
    const { t, usuario, subId } = await contaPaga();
    await t.banco.excluirConta(usuario.id);
    const aviso = t.stripe.falharPagamento(subId);
    t.relogio.avancar(JANELA_CORRIDA_MS - MINUTO);
    expect((await entregar(t, aviso)).status).toBe(503);
  });

  it('assinatura sem o id da nossa conta (não é de um checkout nosso): ignorada na hora, sem pedir repetição', async () => {
    const { t, usuario, subId } = await contaPaga();
    await t.banco.excluirConta(usuario.id);
    // Tira da assinatura da Stripe o rastro da nossa conta.
    const sub = (t.stripe as unknown as { achar(id: string): { metadata: Record<string, string>; customer: string } }).achar(subId);
    sub.metadata = {};
    sub.customer = 'cus_de_ninguem';

    const r = await entregar(t, t.stripe.falharPagamento(subId));
    expect(r.status).toBe(200);
    expect(await json(r)).toEqual({ recebido: true, ignorado: true });
  });
});
