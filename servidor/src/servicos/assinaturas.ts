import type { DadosAssinatura, EventoCobranca } from '../cobranca/interface';
import type { Dependencias } from '../deps';

/**
 * Quanto tempo, desde que a Stripe criou o aviso, vale a pena pedir para ela repetir quando a conta ainda não existe.
 * Passado isso, a conta não vai mais aparecer: o aviso é ignorado.
 */
export const JANELA_CORRIDA_MS = 15 * 60_000;

/**
 * O que aconteceu com um aviso de assinatura:
 * - `gravada`: o estado foi guardado.
 * - `ignorada`: a conta não existe e não vai existir (nunca existiu, foi excluída ou o aviso é velho); nada a fazer.
 * - `repetir`: a conta não foi achada, mas o aviso é recente e a assinatura segue viva: pode ser corrida (a conta
 *   ainda está sendo criada). Quem chama responde 5xx para a Stripe reenviar.
 */
export type ResultadoSincronia = 'gravada' | 'ignorada' | 'repetir';

/** O mais antigo dos dois (datas ISO); null conta como ausente. */
function maisAntiga(a: string | null, b: string): string {
  return a && new Date(a).getTime() < new Date(b).getTime() ? a : b;
}

/**
 * Grava no banco o estado real da assinatura (acabado de buscar no meio de pagamento).
 * Atraso: `atrasadaDesde` guarda a primeira falha e não anda enquanto a assinatura segue atrasada;
 * ao voltar a pagar, é zerado, e uma falha nova começa outra carência.
 *
 * Conta não encontrada (regra do webhook, documentada no README):
 * 1. o aviso não traz o id da nossa conta (não é de uma assinatura nossa) -> ignorada;
 * 2. a assinatura já terminou (é o que sobra depois de excluir a conta, que cancela tudo na Stripe) -> ignorada;
 * 3. aviso recente (até JANELA_CORRIDA_MS) de assinatura viva -> repetir, pois a conta pode ainda estar sendo criada;
 * 4. aviso mais velho -> ignorada.
 */
export async function sincronizarAssinatura(
  deps: Dependencias,
  dados: DadosAssinatura,
  evento: Pick<EventoCobranca, 'tipo' | 'criadoEm' | 'clienteId' | 'contaId'>,
): Promise<ResultadoSincronia> {
  const { banco } = deps;
  let conta = dados.contaId ? await banco.buscarConta(dados.contaId) : null;
  if (!conta && dados.clienteId) conta = await banco.buscarContaPorCliente(dados.clienteId);
  if (!conta && evento.clienteId) conta = await banco.buscarContaPorCliente(evento.clienteId);
  if (!conta && evento.contaId) conta = await banco.buscarConta(evento.contaId);
  if (!conta) {
    const agoraMs = deps.agora().getTime();
    const sabeDeQuemE = Boolean(dados.contaId || evento.contaId);
    const terminou = dados.status === 'cancelada' && (!dados.ateEm || new Date(dados.ateEm).getTime() <= agoraMs);
    // `!(idade >= janela)`: data ilegível conta como recente (na dúvida, a Stripe repete).
    const recente = !(agoraMs - new Date(evento.criadoEm).getTime() >= JANELA_CORRIDA_MS);
    const resultado: ResultadoSincronia = sabeDeQuemE && !terminou && recente ? 'repetir' : 'ignorada';
    deps.log('aviso', 'webhook_sem_conta', { tipo: evento.tipo, assinatura: dados.id, resultado });
    return resultado;
  }
  if (dados.clienteId && conta.clienteCobrancaId !== dados.clienteId) {
    await banco.definirClienteCobranca(conta.id, dados.clienteId);
  }

  const anterior = await banco.buscarAssinatura(dados.id);
  const agora = deps.agora().toISOString();
  let atrasadaDesde: string | null = null;
  if (dados.status === 'atrasada') {
    // O aviso de cobrança recusada diz a hora da falha; nos outros, vale a hora em que ficamos sabendo.
    const horaDaFalha = evento.tipo === 'invoice.payment_failed' ? evento.criadoEm : agora;
    atrasadaDesde = maisAntiga(anterior?.status === 'atrasada' ? anterior.atrasadaDesde : null, horaDaFalha);
  }

  await banco.salvarAssinatura({
    id: dados.id,
    contaId: conta.id,
    plano: dados.plano,
    ciclo: dados.ciclo,
    status: dados.status,
    ateEm: dados.ateEm,
    atrasadaDesde,
    atualizadaEm: agora,
  });
  deps.log('info', 'assinatura_atualizada', { tipo: evento.tipo, status: dados.status, plano: dados.plano });
  return 'gravada';
}
