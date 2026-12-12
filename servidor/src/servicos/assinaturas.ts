import type { DadosAssinatura, EventoCobranca } from '../cobranca/interface';
import type { Dependencias } from '../deps';

/** O mais antigo dos dois (datas ISO); null conta como ausente. */
function maisAntiga(a: string | null, b: string): string {
  return a && new Date(a).getTime() < new Date(b).getTime() ? a : b;
}

/**
 * Grava no banco o estado real da assinatura (acabado de buscar no meio de pagamento).
 * Atraso: `atrasadaDesde` guarda a primeira falha e não anda enquanto a assinatura segue atrasada;
 * ao voltar a pagar, é zerado, e uma falha nova começa outra carência.
 * Devolve false se não achou a conta dona da assinatura.
 */
export async function sincronizarAssinatura(
  deps: Dependencias,
  dados: DadosAssinatura,
  evento: Pick<EventoCobranca, 'tipo' | 'criadoEm' | 'clienteId' | 'contaId'>,
): Promise<boolean> {
  const { banco } = deps;
  let conta = dados.contaId ? await banco.buscarConta(dados.contaId) : null;
  if (!conta && dados.clienteId) conta = await banco.buscarContaPorCliente(dados.clienteId);
  if (!conta && evento.clienteId) conta = await banco.buscarContaPorCliente(evento.clienteId);
  if (!conta && evento.contaId) conta = await banco.buscarConta(evento.contaId);
  if (!conta) {
    deps.log('aviso', 'webhook_sem_conta', { evento: evento.tipo, assinatura: dados.id });
    return false;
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
  deps.log('info', 'assinatura_atualizada', { evento: evento.tipo, status: dados.status, plano: dados.plano });
  return true;
}
