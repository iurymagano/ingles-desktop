import type { Hono } from 'hono';
import {
  ROTAS,
  type Assinatura,
  type PedidoCheckout,
  type RespostaCancelar,
  type RespostaCheckout,
  type RespostaPortal,
} from '../app-compartilhado';
import { ErroAvisoInvalido } from '../cobranca/interface';
import type { Dependencias } from '../deps';
import { ErroApi, MENSAGENS } from '../erros';
import { assinaturaPublica, situacaoDaConta, temAcesso } from '../planos';
import { type ResultadoSincronia, sincronizarAssinatura } from '../servicos/assinaturas';
import { type Ambiente, exigirLogin, lerJson } from './contexto';

function lerPedidoCheckout(corpo: Record<string, unknown>): PedidoCheckout {
  const { plano, ciclo } = corpo;
  if ((plano !== 'pro' && plano !== 'fluente') || (ciclo !== 'mensal' && ciclo !== 'anual')) {
    throw new ErroApi('entrada_invalida', MENSAGENS.planoInvalido);
  }
  return { plano, ciclo };
}

export function rotasAssinatura(app: Hono<Ambiente>, deps: Dependencias): void {
  const login = exigirLogin(deps);
  const base = deps.config.urlPublica;

  /** O cliente da conta no meio de pagamento; cria no primeiro uso. */
  async function clienteDaConta(conta: { id: string; email: string; clienteCobrancaId: string | null }): Promise<string> {
    if (conta.clienteCobrancaId) return conta.clienteCobrancaId;
    const clienteId = await deps.cobranca.criarCliente({ id: conta.id, email: conta.email });
    await deps.banco.definirClienteCobranca(conta.id, clienteId);
    return clienteId;
  }

  app.post(ROTAS.checkout.caminho, login, async (c) => {
    const pedido = lerPedidoCheckout(await lerJson(c));
    const conta = c.get('conta');
    const agora = deps.agora();

    // Quem já paga (ou está em atraso) troca de plano e renova pelo portal; assim não cobra duas vezes.
    const registros = await deps.banco.listarAssinaturas(conta.id);
    if (registros.some((r) => temAcesso(r, agora) || r.status === 'atrasada')) {
      throw new ErroApi('entrada_invalida', MENSAGENS.jaTemAssinatura);
    }

    const clienteId = await clienteDaConta(conta);
    const sessao = await deps.cobranca.criarCheckout({
      clienteId,
      contaId: conta.id,
      plano: pedido.plano,
      ciclo: pedido.ciclo,
      urlSucesso: `${base}/retorno/sucesso`,
      urlCancelado: `${base}/retorno/cancelado`,
    });
    deps.log('info', 'checkout_criado', { plano: pedido.plano, ciclo: pedido.ciclo });
    const corpo: RespostaCheckout = { url: sessao.url };
    return c.json(corpo);
  });

  app.post(ROTAS.portal.caminho, login, async (c) => {
    const conta = c.get('conta');
    if (!conta.clienteCobrancaId) throw new ErroApi('sem_assinatura', MENSAGENS.semCliente);
    const sessao = await deps.cobranca.criarPortal({ clienteId: conta.clienteCobrancaId, urlRetorno: `${base}/retorno/portal` });
    const corpo: RespostaPortal = { url: sessao.url };
    return c.json(corpo);
  });

  app.post(ROTAS.cancelar.caminho, login, async (c) => {
    const conta = c.get('conta');
    const agora = deps.agora();
    const registros = await deps.banco.listarAssinaturas(conta.id);
    const { assinatura } = situacaoDaConta(registros, agora);

    // Sem assinatura que dê acesso (ativa, cancelada até o fim do período ou em carência): nada para cancelar.
    if (!assinatura || !temAcesso(assinatura, agora)) {
      throw new ErroApi('sem_assinatura', MENSAGENS.semAssinatura);
    }
    // Já cancelada para o fim do período: devolve como está (pedir de novo não muda nada).
    if (assinatura.status !== 'cancelada') {
      const dados = await deps.cobranca.cancelarNoFimDoPeriodo(assinatura.id);
      await sincronizarAssinatura(deps, dados, { tipo: 'cancelamento', criadoEm: agora.toISOString(), clienteId: null, contaId: conta.id });
      deps.log('info', 'assinatura_cancelada', { plano: dados.plano });
    }
    const atual = await deps.banco.buscarAssinatura(assinatura.id);
    const publica: Assinatura | null = assinaturaPublica(atual);
    if (!publica) throw new ErroApi('sem_assinatura', MENSAGENS.semAssinatura);
    const corpo: RespostaCancelar = { assinatura: publica };
    return c.json(corpo);
  });

  // Webhook do meio de pagamento. O corpo precisa ser lido CRU (c.req.text()): a assinatura é
  // calculada sobre os bytes exatos, e reler como JSON a invalidaria.
  app.post(ROTAS.webhookPagamento.caminho, async (c) => {
    const corpoCru = await c.req.text();
    let evento;
    try {
      evento = await deps.cobranca.lerEvento(corpoCru, c.req.header('stripe-signature') ?? null);
    } catch (erro) {
      if (erro instanceof ErroAvisoInvalido) {
        deps.log('aviso', 'webhook_assinatura_invalida');
        throw new ErroApi('entrada_invalida', MENSAGENS.avisoInvalido);
      }
      throw erro;
    }
    if (!evento.assinaturaId) return c.json({ recebido: true, ignorado: true });

    // Idempotência: o mesmo evento pode chegar mais de uma vez. Se o processamento falhar,
    // esquece o id e responde erro, para a Stripe reenviar.
    if (!(await deps.banco.registrarEvento(evento.id))) return c.json({ recebido: true, duplicado: true });
    let resultado: ResultadoSincronia = 'gravada';
    try {
      // Não confia no que o aviso diz: busca o estado real da assinatura antes de mexer no plano.
      const dados = await deps.cobranca.buscarAssinatura(evento.assinaturaId);
      if (dados) resultado = await sincronizarAssinatura(deps, dados, evento);
    } catch (erro) {
      await deps.banco.esquecerEvento(evento.id).catch(() => undefined);
      throw erro;
    }
    if (resultado !== 'gravada') {
      // Sem conta: o aviso não fica marcado como processado, para valer se for reenviado depois (a pedido, ou porque a
      // conta voltou). Corrida (aviso recente, conta ainda não existe): 503, e a Stripe reenvia sozinha.
      await deps.banco.esquecerEvento(evento.id).catch(() => undefined);
      if (resultado === 'repetir') throw new ErroApi('indisponivel', MENSAGENS.indisponivel);
      return c.json({ recebido: true, ignorado: true });
    }
    return c.json({ recebido: true });
  });
}
