import { CobrancaStripe } from './stripe';
import { PRODUTOS_LOCAIS, StripeFalso } from './stripe-falso';

/** Cobrança do modo local: o adaptador real da Stripe falando com a Stripe falsa. */
export function criarCobrancaLocal(urlBase: string, agora: () => Date = () => new Date()) {
  const stripe = new StripeFalso(urlBase, agora);
  const cobranca = new CobrancaStripe(stripe, { produtos: PRODUTOS_LOCAIS, segredoWebhook: stripe.segredoWebhook });
  return { cobranca, stripe };
}
