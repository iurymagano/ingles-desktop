import type { Auth } from './auth/interface';
import type { Banco } from './banco/interface';
import type { Cobranca } from './cobranca/interface';
import type { AvisoAssinado } from './cobranca/stripe-falso';
import type { Config } from './config';
import type { Tutor } from './ia/interface';
import type { Log } from './log';

/** Tudo de que o servidor depende. O modo local e os testes trocam cada peça por uma versão em memória. */
export interface Dependencias {
  config: Config;
  banco: Banco;
  auth: Auth;
  tutor: Tutor;
  cobranca: Cobranca;
  log: Log;
  agora: () => Date;
  /** Chave do hash de e-mail e IP nos limites anti-abuso (ANTIABUSO_SEGREDO em produção). Nunca vai a log. */
  segredoHash: string;
  /** Só no modo local: a página de pagamento falsa. */
  pagamentoLocal?: { aprovarCheckout(id: string): (AvisoAssinado & { urlSucesso: string }) | null };
}
