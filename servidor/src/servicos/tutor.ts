import type { ErroTutor, Resultado } from '../app-compartilhado';
import type { RegistroConta } from '../banco/interface';
import type { Dependencias } from '../deps';
import { ErroApi, mensagemLimite } from '../erros';
import { resumoDeErro } from '../log';
import { LIMITES, escolherModelo, montarUso, situacaoDaConta } from '../planos';
import { diaSaoPaulo } from '../tempo';

const NAO_CONTOU = 'Esse pedido não foi contado.';

/** Erro do tutor -> erro do servidor. Falha de configuração nossa vira 503; falha da IA, 502. */
export function erroDaIa(erro: ErroTutor, deps: Dependencias): ErroApi {
  switch (erro.codigo) {
    case 'entrada-invalida':
      return new ErroApi('entrada_invalida', erro.mensagem);
    case 'sem-chave':
    case 'chave-invalida':
    case 'modelo':
      deps.log('erro', 'tutor_configuracao', { codigo: erro.codigo });
      return new ErroApi('indisponivel', `O tutor está indisponível no momento. Tente de novo mais tarde. ${NAO_CONTOU}`);
    case 'recusa':
      return new ErroApi('erro_ia', `${erro.mensagem} ${NAO_CONTOU}`);
    case 'limite':
      return new ErroApi('erro_ia', `O tutor está com muitos pedidos agora. Tente de novo em instantes. ${NAO_CONTOU}`);
    case 'resposta-invalida':
      return new ErroApi('erro_ia', `O tutor respondeu fora do formato esperado. Tente de novo. ${NAO_CONTOU}`);
    default:
      return new ErroApi('erro_ia', `O tutor não respondeu agora. Tente de novo em instantes. ${NAO_CONTOU}`);
  }
}

/**
 * Um pedido ao tutor, na ordem que importa:
 * 1. calcula o plano de agora e conta o pedido de forma atômica (barra se passou do limite);
 * 2. escolhe o modelo pela contagem já atualizada (regra do Fluente);
 * 3. chama a IA; se ela falhar, desfaz a contagem e responde erro.
 * A entrada já deve ter sido validada antes (pedido inválido não conta).
 */
export async function executarPedido<T>(
  deps: Dependencias,
  conta: RegistroConta,
  tipo: 'explicar' | 'conversar' | 'corrigir',
  chamar: (modelo: string) => Promise<Resultado<T>>,
) {
  const agora = deps.agora();
  const dia = diaSaoPaulo(agora);
  const { plano } = situacaoDaConta(await deps.banco.listarAssinaturas(conta.id), agora);

  const uso = await deps.banco.registrarPedido(conta.id, dia, LIMITES[plano]);
  if (!uso.permitido && uso.bloqueio) {
    throw new ErroApi('limite_atingido', mensagemLimite(uso.bloqueio, plano), {
      limite: { plano, tipo: uso.bloqueio, uso: montarUso(plano, uso.hoje, uso.mes, agora) },
    });
  }

  const modelo = escolherModelo(plano, uso.mes, deps.config.modelos);
  let resultado: Resultado<T>;
  try {
    resultado = await chamar(modelo);
  } catch (erro) {
    deps.log('erro', 'tutor_excecao', { tipo, detalhe: resumoDeErro(erro) });
    resultado = { ok: false, erro: { codigo: 'desconhecido', mensagem: '', tentarDeNovo: true } };
  }

  if (!resultado.ok) {
    try {
      await deps.banco.devolverPedido(conta.id, dia);
    } catch (erro) {
      deps.log('erro', 'devolver_pedido_falhou', { detalhe: resumoDeErro(erro) });
    }
    throw erroDaIa(resultado.erro, deps);
  }

  deps.log('info', 'tutor_ok', { tipo, plano, modelo });
  return { resposta: resultado.resposta, uso: montarUso(plano, uso.hoje, uso.mes, agora) };
}
