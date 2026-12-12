/**
 * Cria ou confere, na Stripe, os produtos e preços do Inglês Desktop (veja `npm run catalogo -- --ajuda`
 * e o README, seção "Stripe"). Roda com a chave de TESTE; a chave do modo real só com --producao.
 */
import Stripe from 'stripe';
import { rodarCatalogo } from '../src/cobranca/catalogo-cli';
import type { ClienteCatalogo } from '../src/cobranca/catalogo';

const codigo = await rodarCatalogo({
  argumentos: process.argv.slice(2),
  ambiente: process.env,
  criarCliente: (chave) => new Stripe(chave, { maxNetworkRetries: 2, timeout: 20_000 }) as unknown as ClienteCatalogo,
  escrever: (linha) => process.stdout.write(`${linha}\n`),
});
process.exitCode = codigo;
