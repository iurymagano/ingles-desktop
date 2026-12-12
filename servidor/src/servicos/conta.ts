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
