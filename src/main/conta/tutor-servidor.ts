// O tutor pelo servidor da conta: é o único caminho do app até o Claude (a chave fica no servidor, nunca no app).
// O servidor já valida, mas o app confere de novo antes de mostrar (não confia no formato que chega).
import type { ErroTutor, Resultado, ResultadoConversa, ResultadoCorrecao, ResultadoTutor } from '../../shared/tipos';
import { ERRO_ENTRADA, ERRO_ENTRADA_CORRECAO, ERRO_PRECISA_ENTRAR, ERRO_RESPOSTA } from '../tutor/erros';
import { normalizarEntrada, validarResposta } from '../tutor/esquema';
import { normalizarPedidoConversa, normalizarTextoCorrecao, validarConversa, validarCorrecao } from '../tutor/esquema-conversa';
import { ESPERA_PADRAO_S, type ClienteServidorLike, type FalhaServidor, type RespostaTutorBruta, type Retorno } from './cliente';
import type { Falha, RetornoConta, ServicoConta } from './servico';

/** O pedaço do serviço que o tutor usa (facilita o teste). */
export type ContaParaTutor = Pick<ServicoConta, 'chamar' | 'aplicarUso' | 'aplicarLimite'>;

function erroHttp(falha: Extract<FalhaServidor, { tipo: 'http' }>): ErroTutor {
  const m = falha.mensagem;
  switch (falha.codigo) {
    case 'limite_atingido':
      return {
        codigo: 'limite-atingido',
        mensagem: m ?? 'Você chegou ao limite de pedidos do seu plano.',
        tentarDeNovo: false,
        ...(falha.limite ? { limite: falha.limite } : {}),
      };
    case 'nao_autenticado':
      return ERRO_PRECISA_ENTRAR;
    case 'entrada_invalida':
      return { codigo: 'entrada-invalida', mensagem: m ?? ERRO_ENTRADA.mensagem, tentarDeNovo: false };
    case 'muitas_tentativas':
      return {
        codigo: 'limite',
        mensagem: m ?? 'Muitos pedidos seguidos. Espere um instante e tente de novo.',
        tentarDeNovo: true,
        esperarSegundos: falha.esperarSegundos ?? ESPERA_PADRAO_S,
      };
    case 'erro_ia':
      return { codigo: 'resposta-invalida', mensagem: m ?? ERRO_RESPOSTA.mensagem, tentarDeNovo: true };
    case 'indisponivel':
      return { codigo: 'rede', mensagem: m ?? 'O servidor está instável agora. Tente de novo em instantes.', tentarDeNovo: true };
    default:
      return { codigo: 'desconhecido', mensagem: m ?? 'Algo deu errado ao falar com o servidor. Tente de novo.', tentarDeNovo: true };
  }
}

export function erroTutorDaFalha(falha: Falha): ErroTutor {
  switch (falha.tipo) {
    case 'sem-sessao':
    case 'sessao-vencida':
      return ERRO_PRECISA_ENTRAR;
    case 'rede':
      return { codigo: 'rede', mensagem: 'Não consegui falar com o servidor. Confira sua conexão e tente de novo.', tentarDeNovo: true };
    case 'timeout':
      return { codigo: 'timeout', mensagem: 'A resposta demorou demais. Confira sua conexão e tente de novo.', tentarDeNovo: true };
    case 'formato':
      return ERRO_RESPOSTA;
    case 'http':
      return erroHttp(falha);
  }
}

async function pedir<T>(
  conta: ContaParaTutor,
  chamada: (cliente: ClienteServidorLike, token: string) => Promise<Retorno<RespostaTutorBruta>>,
  validar: (bruto: unknown) => T | null,
): Promise<Resultado<T>> {
  const r: RetornoConta<RespostaTutorBruta> = await conta.chamar(chamada);
  if (!r.ok) {
    const erro = erroTutorDaFalha(r.falha);
    if (erro.limite) conta.aplicarLimite(erro.limite);
    return { ok: false, erro };
  }
  // O pedido foi atendido (e contado): o uso novo vale mesmo se a resposta vier fora do formato.
  conta.aplicarUso(r.valor.uso);
  const validada = validar(r.valor.resposta);
  return validada ? { ok: true, resposta: validada } : { ok: false, erro: ERRO_RESPOSTA };
}

export async function perguntarPeloServidor(textoBruto: string, conta: ContaParaTutor): Promise<ResultadoTutor> {
  const texto = normalizarEntrada(textoBruto);
  if (!texto) return { ok: false, erro: ERRO_ENTRADA };
  return pedir(conta, (c, token) => c.explicar(token, texto), validarResposta);
}

export async function conversarPeloServidor(pedidoBruto: unknown, conta: ContaParaTutor): Promise<ResultadoConversa> {
  const pedido = normalizarPedidoConversa(pedidoBruto);
  if (!pedido) return { ok: false, erro: ERRO_ENTRADA };
  return pedir(conta, (c, token) => c.conversar(token, pedido), validarConversa);
}

export async function corrigirPeloServidor(textoBruto: string, conta: ContaParaTutor): Promise<ResultadoCorrecao> {
  const texto = normalizarTextoCorrecao(textoBruto);
  if (!texto) return { ok: false, erro: ERRO_ENTRADA_CORRECAO };
  return pedir(conta, (c, token) => c.corrigir(token, texto), validarCorrecao);
}
