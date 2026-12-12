import type { Conta } from '../app-compartilhado';
import type { RegistroConta } from '../banco/interface';
import type { Dependencias } from '../deps';
import { assinaturaPublica, montarUso, situacaoDaConta, tutorAvancadoDisponivel } from '../planos';
import { diaSaoPaulo } from '../tempo';

/** A conta como o app a vê: plano de hoje, uso e assinatura. O plano é sempre calculado aqui, nunca guardado. */
export async function montarConta(deps: Dependencias, conta: RegistroConta): Promise<Conta> {
  const agora = deps.agora();
  const registros = await deps.banco.listarAssinaturas(conta.id);
  const { plano, assinatura } = situacaoDaConta(registros, agora);
  const { hoje, mes } = await deps.banco.lerUso(conta.id, diaSaoPaulo(agora));
  return {
    email: conta.email,
    plano,
    uso: montarUso(plano, hoje, mes, agora),
    assinatura: assinaturaPublica(assinatura),
    tutorAvancado: tutorAvancadoDisponivel(plano, mes),
  };
}

/**
 * Exclui a conta (LGPD): cancela já a assinatura no meio de pagamento, apaga o usuário no login (as
 * linhas dele no banco saem em cascata) e confere o banco. A ordem importa: se o pagamento não puder
 * ser encerrado, a conta fica de pé e o erro volta, para a pessoa tentar de novo, em vez de apagar o
 * acesso e seguir cobrando. Cada passo aguenta ser repetido.
 */
export async function excluirConta(deps: Dependencias, conta: RegistroConta): Promise<void> {
  const canceladas = conta.clienteCobrancaId ? await deps.cobranca.encerrarCliente(conta.clienteCobrancaId) : 0;
  await deps.auth.excluirUsuario(conta.id);
  await deps.banco.excluirConta(conta.id);
  deps.log('info', 'conta_excluida', { assinaturasCanceladas: canceladas });
}
