// Servidor do contrato (docs/api-servidor.md) em miniatura, só para os testes e2e do app.
// Fica em 127.0.0.1, numa porta livre; guarda o que recebeu para o teste conferir.
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Assinatura, Ciclo, Conta, Plano, PlanoPago, Sessao, Uso } from '../../src/shared/api-servidor';
import { RESPOSTA_EXPLICAR } from '../unit/ajuda-conta';

export const CODIGO_CERTO = '123456';

export interface Chamada {
  metodo: string;
  caminho: string;
  /** Token recebido no cabeçalho Authorization (sem "Bearer "), ou null. */
  token: string | null;
  corpo: unknown;
}

export interface OpcoesServidorFalso {
  /** Pedidos por dia no plano Grátis (padrão 10). */
  limiteDia?: number;
  /** Pedidos já feitos hoje quando o teste começa. */
  usoInicial?: number;
  /** Plano da conta nova (padrão grátis). */
  plano?: Plano;
  /** Responde 429 ao pedir código, com este Retry-After (segundos) ou sem o cabeçalho. */
  muitasTentativas?: { retryAfter: number | null };
  /** Token de acesso vence em tantos segundos (padrão 3600). */
  validadeSegundos?: number;
}

export interface ServidorFalso {
  url: string;
  chamadas: Chamada[];
  /** Quantas vezes cada token de acesso foi aceito, para provar a renovação. */
  renovacoes(): number;
  /** Simula o pagamento confirmado (o webhook da Stripe): a conta passa ao plano. */
  confirmarPagamento(plano: PlanoPago, ciclo: Ciclo): void;
  /** Invalida o token de acesso atual (próxima chamada recebe 401 e o app renova). */
  vencerTokenDeAcesso(): void;
  /** O servidor esquece as sessões: nem o token de acesso nem o de renovação valem mais. */
  encerrarSessoes(): void;
  /** Muda o estado da assinatura (ex.: atrasada). `ateEm` (instante ISO) troca também o fim do período ou da carência. */
  definirStatus(status: Assinatura['status'], ateEm?: string): void;
  /** Próxima exclusão de conta responde este erro (503, por exemplo); null volta ao normal. */
  falharExclusao(status: number | null): void;
  /** true depois de DELETE /v1/conta: a conta, a assinatura e as sessões deixaram de existir. */
  contaExcluida(): boolean;
  conta(): Conta;
  fechar(): Promise<void>;
}

function proximaMeiaNoite(): string {
  const d = new Date();
  d.setUTCHours(27, 0, 0, 0); // 00:00 em São Paulo (UTC-3), do dia seguinte
  return d.toISOString();
}

async function lerCorpo(req: IncomingMessage): Promise<unknown> {
  const partes: Buffer[] = [];
  for await (const p of req) partes.push(p as Buffer);
  const texto = Buffer.concat(partes).toString('utf8');
  if (!texto) return null;
  try {
    return JSON.parse(texto) as unknown;
  } catch {
    return null;
  }
}

export async function iniciarServidorFalso(op: OpcoesServidorFalso = {}): Promise<ServidorFalso> {
  const chamadas: Chamada[] = [];
  const limiteGratis = op.limiteDia ?? 10;
  let plano: Plano = op.plano ?? 'gratis';
  let assinatura: Assinatura | null = null;
  let hoje = op.usoInicial ?? 0;
  let mes = hoje;
  let emailAtual = 'ana@exemplo.com';
  let serie = 0;
  let acessoValido = '';
  let renovacaoValida = '';
  let renovacoes = 0;
  let excluida = false;
  let falhaAoExcluir: number | null = null;
  const validade = (op.validadeSegundos ?? 3600) * 1000;

  const limiteDoPlano = (): number | null => (plano === 'gratis' ? limiteGratis : null);
  const uso = (): Uso => ({ hoje, limiteDia: limiteDoPlano(), mes, limiteMes: plano === 'gratis' ? null : 1000, renovaEm: proximaMeiaNoite() });
  const conta = (): Conta => ({ email: emailAtual, plano, uso: uso(), assinatura, tutorAvancado: plano === 'fluente' });
  const novaSessao = (): Sessao => {
    serie += 1;
    acessoValido = `acesso-falso-${serie}-${'a'.repeat(24)}`;
    renovacaoValida = `renovacao-falsa-${serie}-${'b'.repeat(24)}`;
    return { tokenAcesso: acessoValido, tokenRenovacao: renovacaoValida, expiraEm: new Date(Date.now() + validade).toISOString() };
  };

  const servidor: Server = createServer((req, res) => {
    void (async () => {
      const corpo = await lerCorpo(req);
      const caminho = (req.url ?? '').split('?')[0] ?? '';
      const auth = req.headers.authorization;
      const token = auth?.startsWith('Bearer ') ? auth.slice(7) : null;
      chamadas.push({ metodo: req.method ?? '', caminho, token, corpo });

      const responder = (status: number, dados: unknown, cabecalhos: Record<string, string> = {}): void => {
        res.writeHead(status, { 'content-type': 'application/json', ...cabecalhos });
        res.end(JSON.stringify(dados));
      };
      const erro = (status: number, codigo: string, mensagem: string, extra: Record<string, unknown> = {}): void =>
        responder(status, { erro: { codigo, mensagem, ...extra } });

      const campo = (nome: string): string => {
        const v = (corpo as Record<string, unknown> | null)?.[nome];
        return typeof v === 'string' ? v : '';
      };

      if (caminho === '/v1/auth/codigo') {
        if (op.muitasTentativas) {
          const r = op.muitasTentativas.retryAfter;
          return responder(429, { erro: { codigo: 'muitas_tentativas', mensagem: 'Muitos pedidos de código. Espere um pouco.' } }, r === null ? {} : { 'retry-after': String(r) });
        }
        emailAtual = campo('email') || emailAtual;
        return responder(200, { enviado: true });
      }
      if (caminho === '/v1/auth/entrar') {
        if (campo('codigo') !== CODIGO_CERTO) return erro(400, 'codigo_invalido', 'Código errado ou vencido. Peça um novo.');
        emailAtual = campo('email') || emailAtual;
        return responder(200, { sessao: novaSessao(), conta: conta() });
      }
      if (caminho === '/v1/auth/renovar') {
        if (campo('tokenRenovacao') !== renovacaoValida || !renovacaoValida) return erro(401, 'nao_autenticado', 'Sessão encerrada. Entre de novo.');
        renovacoes += 1;
        return responder(200, { sessao: novaSessao() });
      }

      // Daqui para baixo precisa de token de acesso válido.
      if (!token || token !== acessoValido) return erro(401, 'nao_autenticado', 'Sessão vencida. Entre de novo.');

      if (caminho === '/v1/auth/sair') return responder(200, {});
      // DELETE /v1/conta (ROTAS.excluirConta): cancela a assinatura na hora e apaga a conta.
      if (caminho === '/v1/conta' && req.method === 'DELETE') {
        if (falhaAoExcluir !== null) return erro(falhaAoExcluir, 'indisponivel', 'Não consegui excluir agora. Tente de novo em instantes.');
        excluida = true;
        assinatura = null;
        plano = 'gratis';
        acessoValido = '';
        renovacaoValida = '';
        return responder(200, { excluida: true });
      }
      if (caminho === '/v1/conta') return responder(200, conta());
      if (caminho === '/v1/tutor/explicar') {
        const limite = limiteDoPlano();
        if (limite !== null && hoje >= limite) {
          return erro(402, 'limite_atingido', 'Você usou os pedidos de hoje do plano Grátis.', { limite: { plano, tipo: 'dia', uso: uso() } });
        }
        hoje += 1;
        mes += 1;
        return responder(200, { resposta: RESPOSTA_EXPLICAR, uso: uso() });
      }
      if (caminho === '/v1/assinatura/checkout') {
        const p = campo('plano');
        const c = campo('ciclo');
        return responder(200, { url: `http://127.0.0.1:${(servidor.address() as AddressInfo).port}/pagar?plano=${p}&ciclo=${c}` });
      }
      if (caminho === '/v1/assinatura/portal') {
        if (!assinatura) return erro(404, 'sem_assinatura', 'Você ainda não tem assinatura.');
        return responder(200, { url: `http://127.0.0.1:${(servidor.address() as AddressInfo).port}/portal` });
      }
      if (caminho === '/v1/assinatura/cancelar') {
        if (!assinatura || assinatura.status === 'cancelada') return erro(404, 'sem_assinatura', 'Você não tem assinatura ativa.');
        assinatura = { ...assinatura, status: 'cancelada' };
        return responder(200, { assinatura });
      }
      return erro(404, 'entrada_invalida', 'Rota desconhecida.');
    })().catch(() => {
      res.writeHead(500).end();
    });
  });
  await new Promise<void>((ok) => servidor.listen(0, '127.0.0.1', ok));
  const porta = (servidor.address() as AddressInfo).port;

  return {
    url: `http://127.0.0.1:${porta}`,
    chamadas,
    renovacoes: () => renovacoes,
    confirmarPagamento(p, c) {
      plano = p;
      assinatura = { plano: p, ciclo: c, status: 'ativa', ateEm: '2027-01-12T12:00:00.000Z' };
    },
    vencerTokenDeAcesso() {
      acessoValido = 'vencido';
    },
    encerrarSessoes() {
      acessoValido = '';
      renovacaoValida = '';
    },
    definirStatus(status, ateEm) {
      if (assinatura) assinatura = { ...assinatura, status, ...(ateEm ? { ateEm } : {}) };
    },
    falharExclusao(status) {
      falhaAoExcluir = status;
    },
    contaExcluida: () => excluida,
    conta,
    fechar: () =>
      new Promise<void>((ok) => {
        servidor.closeAllConnections();
        servidor.close(() => ok());
      }),
  };
}
