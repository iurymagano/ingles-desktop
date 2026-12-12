import { createClient } from '@supabase/supabase-js';
import { randomBytes } from 'node:crypto';
import Stripe from 'stripe';
import { registrarSegredo } from './app-compartilhado';
import { AuthMemoria } from './auth/memoria';
import { AuthSupabase } from './auth/supabase';
import { BancoMemoria } from './banco/memoria';
import { BancoSupabase } from './banco/supabase';
import { criarCobrancaLocal } from './cobranca/local';
import { CobrancaStripe, type ClienteStripe } from './cobranca/stripe';
import { type Config, lerConfigProducao, modelosDoAmbiente, semBarraFinal } from './config';
import type { Dependencias } from './deps';
import { tutorFalso } from './ia/falsa';
import { criarTutorAnthropic } from './ia/anthropic';
import type { Tutor } from './ia/interface';
import { type Log } from './log';

export interface OpcoesLocais {
  /** Base pública do servidor local, ex.: http://127.0.0.1:8787. */
  urlPublica: string;
  log: Log;
  agora?: () => Date;
  /** Troca o tutor falso (os testes usam para conferir o modelo escolhido ou provocar falhas). */
  tutor?: Tutor;
  env?: Record<string, string | undefined>;
  /** Os testes ligam para simular a Vercel (cabeçalhos de IP confiáveis). No modo local fica desligado. */
  confiarEmCabecalhosDeIp?: boolean;
}

/** Tudo em memória, sem conta em nenhum serviço: modo local e testes. Código de login fixo: 000000. */
export function criarDependenciasLocais(opcoes: OpcoesLocais) {
  const agora = opcoes.agora ?? (() => new Date());
  const urlPublica = semBarraFinal(opcoes.urlPublica);
  const config: Config = {
    modo: 'local',
    urlPublica,
    modelos: modelosDoAmbiente(opcoes.env ?? {}),
    confiarEmCabecalhosDeIp: opcoes.confiarEmCabecalhosDeIp ?? false,
  };
  const banco = new BancoMemoria();
  const auth = new AuthMemoria(agora);
  const { cobranca, stripe } = criarCobrancaLocal(urlPublica, agora);
  const deps: Dependencias = {
    config,
    banco,
    auth,
    tutor: opcoes.tutor ?? tutorFalso,
    cobranca,
    log: opcoes.log,
    agora,
    segredoHash: randomBytes(32).toString('hex'),
    pagamentoLocal: { aprovarCheckout: (id) => stripe.aprovarCheckout(id) },
  };
  return { deps, banco, auth, stripe };
}

/** Peças reais: Supabase, Anthropic e Stripe. Lança ErroConfig (só com os NOMES) se faltar variável. */
export function criarDependenciasProducao(env: Record<string, string | undefined>, log: Log): Dependencias {
  const cfg = lerConfigProducao(env);
  for (const segredo of [
    cfg.anthropicApiKey,
    cfg.supabaseServiceRoleKey,
    cfg.supabaseAnonKey,
    cfg.stripeSecretKey,
    cfg.stripeWebhookSecret,
    cfg.antiabusoSegredo,
  ]) {
    registrarSegredo(segredo);
  }

  const semSessao = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
  const admin = createClient(cfg.supabaseUrl, cfg.supabaseServiceRoleKey, semSessao);
  const stripe = new Stripe(cfg.stripeSecretKey, { maxNetworkRetries: 2, timeout: 20_000 });

  return {
    config: cfg,
    banco: new BancoSupabase(admin),
    auth: new AuthSupabase(admin, () => createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, semSessao)),
    tutor: criarTutorAnthropic(cfg.anthropicApiKey, log),
    cobranca: new CobrancaStripe(stripe as unknown as ClienteStripe, {
      produtos: { pro: cfg.stripeProdutoPro, fluente: cfg.stripeProdutoFluente },
      segredoWebhook: cfg.stripeWebhookSecret,
    }),
    log,
    agora: () => new Date(),
    segredoHash: cfg.antiabusoSegredo,
  };
}
