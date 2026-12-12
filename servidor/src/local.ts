import { serve } from '@hono/node-server';
import { criarApp } from './app';
import { CODIGO_LOCAL } from './auth/memoria';
import { PORTA_LOCAL } from './config';
import { criarDependenciasLocais, criarDependenciasProducao } from './fabrica';
import { criarLog } from './log';

/**
 * Servidor na sua máquina, só em 127.0.0.1 (porta PORTA, padrão 8787).
 * - SERVIDOR_MODO=local (padrão): banco, login, tutor e pagamento são falsos e vivem na memória
 *   (somem ao parar). Não precisa de conta em nenhum serviço.
 * - SERVIDOR_MODO=producao: usa os serviços de verdade (Supabase, Anthropic, Stripe) com as variáveis
 *   do arquivo `.env` desta pasta. Serve para testar a configuração antes de publicar.
 */
const porta = Number(process.env.PORTA) || PORTA_LOCAL;
const urlPublica = `http://127.0.0.1:${porta}`;
const log = criarLog();
const modo = process.env.SERVIDOR_MODO?.trim() || 'local';

if (modo !== 'local' && modo !== 'producao') {
  process.stderr.write(`SERVIDOR_MODO deve ser "local" ou "producao" (veio "${modo}").\n`);
  process.exit(1);
}

const deps =
  modo === 'local'
    ? criarDependenciasLocais({ urlPublica, log, env: process.env }).deps
    : criarDependenciasProducao({ ...process.env, URL_PUBLICA: process.env.URL_PUBLICA || urlPublica }, log);

serve({ fetch: criarApp(deps).fetch, port: porta, hostname: '127.0.0.1' }, () => {
  if (modo === 'local') {
    process.stdout.write(`Servidor local em ${urlPublica} (modo local: banco, login, tutor e pagamento falsos)\n`);
    process.stdout.write(`Código de login de qualquer e-mail: ${CODIGO_LOCAL}\n`);
  } else {
    process.stdout.write(`Servidor em ${urlPublica} com os serviços de verdade (Supabase, Anthropic, Stripe)\n`);
  }
});
