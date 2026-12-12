import { MODELO_AVANCADO_PADRAO, MODELO_ECONOMICO_PADRAO, type ModelosIa } from './planos';

export type Modo = 'local' | 'producao';

export const PORTA_LOCAL = 8787;

export interface Config {
  modo: Modo;
  /** Base pública do servidor, sem barra no fim. Usada nas páginas de retorno do pagamento. */
  urlPublica: string;
  modelos: ModelosIa;
  /**
   * true só atrás da Vercel, que põe o IP de quem chamou em `x-vercel-forwarded-for` e `x-real-ip`. Em qualquer outro
   * lugar esses cabeçalhos vêm do cliente (que pode forjá-los), então o IP vem da conexão.
   */
  confiarEmCabecalhosDeIp: boolean;
}

export interface ConfigProducao extends Config {
  modo: 'producao';
  anthropicApiKey: string;
  supabaseUrl: string;
  supabaseServiceRoleKey: string;
  supabaseAnonKey: string;
  stripeSecretKey: string;
  stripeWebhookSecret: string;
  stripeProdutoPro: string;
  stripeProdutoFluente: string;
  /** Chave do hash de e-mail e IP nos limites anti-abuso. Só serve a isso: não é a chave do Supabase. */
  antiabusoSegredo: string;
}

export class ErroConfig extends Error {
  constructor(readonly faltando: string[]) {
    super(`Faltam variáveis de ambiente: ${faltando.join(', ')}`);
    this.name = 'ErroConfig';
  }
}

export function modelosDoAmbiente(env: Record<string, string | undefined>): ModelosIa {
  return {
    economico: env.IA_MODELO_ECONOMICO?.trim() || MODELO_ECONOMICO_PADRAO,
    avancado: env.IA_MODELO_AVANCADO?.trim() || MODELO_AVANCADO_PADRAO,
  };
}

export function semBarraFinal(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

const OBRIGATORIAS = [
  'ANTHROPIC_API_KEY',
  'SUPABASE_URL',
  'SUPABASE_SERVICE_ROLE_KEY',
  'SUPABASE_ANON_KEY',
  'STRIPE_SECRET_KEY',
  'STRIPE_WEBHOOK_SECRET',
  'STRIPE_PRODUTO_PRO',
  'STRIPE_PRODUTO_FLUENTE',
  'URL_PUBLICA',
  'ANTIABUSO_SEGREDO',
] as const;

/** Lê o ambiente de produção. Falta alguma variável: lança ErroConfig só com os NOMES que faltam, nunca valores. */
export function lerConfigProducao(env: Record<string, string | undefined>): ConfigProducao {
  const faltando = OBRIGATORIAS.filter((nome) => !env[nome]?.trim());
  if (faltando.length > 0) throw new ErroConfig([...faltando]);
  const v = (nome: (typeof OBRIGATORIAS)[number]) => (env[nome] ?? '').trim();
  return {
    modo: 'producao',
    urlPublica: semBarraFinal(v('URL_PUBLICA')),
    modelos: modelosDoAmbiente(env),
    confiarEmCabecalhosDeIp: env.VERCEL === '1',
    anthropicApiKey: v('ANTHROPIC_API_KEY'),
    supabaseUrl: v('SUPABASE_URL'),
    supabaseServiceRoleKey: v('SUPABASE_SERVICE_ROLE_KEY'),
    supabaseAnonKey: v('SUPABASE_ANON_KEY'),
    stripeSecretKey: v('STRIPE_SECRET_KEY'),
    stripeWebhookSecret: v('STRIPE_WEBHOOK_SECRET'),
    stripeProdutoPro: v('STRIPE_PRODUTO_PRO'),
    stripeProdutoFluente: v('STRIPE_PRODUTO_FLUENTE'),
    antiabusoSegredo: v('ANTIABUSO_SEGREDO'),
  };
}
