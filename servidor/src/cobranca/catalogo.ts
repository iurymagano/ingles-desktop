/**
 * Catálogo da Stripe: os 2 produtos (Pro e Fluente) e os 4 preços (mensal e anual de cada um).
 * O checkout não cria preço na hora: ele acha o preço no catálogo pela `lookup_key` (`pro_mensal`,
 * `pro_anual`, `fluente_mensal`, `fluente_anual`). Assim o portal do cliente consegue trocar de plano
 * entre esses preços. Quem cria e confere o catálogo é `scripts/stripe-catalogo.ts`, a partir de PRECOS.
 */
import type Stripe from 'stripe';
import { PRECOS, type Ciclo, type PlanoPago } from '../app-compartilhado';

export const PLANOS_PAGOS: readonly PlanoPago[] = ['pro', 'fluente'];
export const CICLOS: readonly Ciclo[] = ['mensal', 'anual'];

export const INTERVALO: Record<Ciclo, 'month' | 'year'> = { mensal: 'month', anual: 'year' };

/** Nome mostrado ao cliente na página de pagamento e no portal. */
export const NOME_DO_PRODUTO: Record<PlanoPago, string> = { pro: 'Inglês Desktop Pro', fluente: 'Inglês Desktop Fluente' };

/** `lookup_key` do preço: `pro_mensal`, `pro_anual`, `fluente_mensal`, `fluente_anual`. */
export function chavePreco(plano: PlanoPago, ciclo: Ciclo): string {
  return `${plano}_${ciclo}`;
}

/** O pedaço de um preço da Stripe que conferimos. */
export interface PrecoStripe {
  id: string;
  active: boolean;
  currency: string;
  unit_amount: number | null;
  lookup_key: string | null;
  product: string | { id: string };
  recurring: { interval: string; interval_count?: number } | null;
}

export interface ProdutoStripe {
  id: string;
  active: boolean;
  name?: string;
}

/** O pedaço da SDK da Stripe que o script do catálogo usa. */
export interface ClienteCatalogo {
  products: {
    retrieve(id: string): Promise<ProdutoStripe>;
    create(params: Stripe.ProductCreateParams): Promise<ProdutoStripe>;
    update(id: string, params: Stripe.ProductUpdateParams): Promise<ProdutoStripe>;
  };
  prices: {
    list(params: Stripe.PriceListParams): Promise<{ data: PrecoStripe[] }>;
    create(params: Stripe.PriceCreateParams): Promise<PrecoStripe>;
  };
}

/** O catálogo da Stripe não está como o servidor espera (preço faltando ou com valor diferente). */
export class ErroCatalogo extends Error {
  constructor(mensagem: string) {
    super(mensagem);
    this.name = 'ErroCatalogo';
  }
}

export const COMO_CORRIGIR_CATALOGO = 'rode "npm run catalogo" na pasta servidor/ (veja o README)';

function idDoProduto(produto: PrecoStripe['product']): string {
  return typeof produto === 'string' ? produto : produto.id;
}

/**
 * O que, no preço do catálogo, não bate com o contrato (PRECOS, em reais, cobrança mensal ou anual
 * do produto certo). Lista vazia: está certo.
 */
export function divergenciasDoPreco(
  preco: PrecoStripe,
  esperado: { plano: PlanoPago; ciclo: Ciclo; produtoId: string },
  precos: Record<PlanoPago, Record<Ciclo, number>> = PRECOS,
): string[] {
  const problemas: string[] = [];
  const valor = precos[esperado.plano][esperado.ciclo];
  if (preco.currency !== 'brl') problemas.push(`moeda ${preco.currency} (esperado brl)`);
  if (preco.unit_amount !== valor) problemas.push(`valor ${preco.unit_amount ?? 'sem valor'} centavos (esperado ${valor})`);
  const cobranca = preco.recurring;
  if (!cobranca || cobranca.interval !== INTERVALO[esperado.ciclo] || (cobranca.interval_count ?? 1) !== 1) {
    problemas.push(`cobrança ${cobranca ? `a cada ${cobranca.interval_count ?? 1} ${cobranca.interval}` : 'única'} (esperado 1 ${INTERVALO[esperado.ciclo]})`);
  }
  if (idDoProduto(preco.product) !== esperado.produtoId) problemas.push('produto diferente do configurado');
  return problemas;
}

/** Id do produto quando a variável de ambiente está vazia: o script cria o produto com este id. */
export const PRODUTO_PADRAO: Record<PlanoPago, string> = { pro: 'ingles_desktop_pro', fluente: 'ingles_desktop_fluente' };

/**
 * - `conferir`: só olha; não cria nada.
 * - `criar`: cria o que falta. Preço que existe mas com valor diferente do contrato NÃO é mexido (só avisado).
 * - `atualizar`: como `criar`, e troca por um preço novo o que estiver diferente do contrato.
 */
export type ModoCatalogo = 'conferir' | 'criar' | 'atualizar';

export interface OpcoesCatalogo {
  /** Ids dos produtos vindos do ambiente (`STRIPE_PRODUTO_PRO` e `STRIPE_PRODUTO_FLUENTE`); vazio: usa o id padrão. */
  produtos: Partial<Record<PlanoPago, string>>;
  modo: ModoCatalogo;
  /** Os valores esperados; PRECOS por padrão (só os testes passam outros). */
  precos?: Record<PlanoPago, Record<Ciclo, number>>;
}

export type SituacaoProduto = 'ok' | 'criado' | 'faltando';
export type SituacaoPreco = 'ok' | 'criado' | 'atualizado' | 'faltando' | 'diferente';

export interface ItemProduto {
  plano: PlanoPago;
  id: string;
  situacao: SituacaoProduto;
}

export interface ItemPreco {
  chave: string;
  plano: PlanoPago;
  ciclo: Ciclo;
  valor: number;
  /** Id do preço que vale agora; null se não existe. */
  id: string | null;
  situacao: SituacaoPreco;
  /** O que está diferente do contrato (quando `situacao` é `diferente`). */
  problemas: string[];
}

export interface RelatorioCatalogo {
  produtos: ItemProduto[];
  precos: ItemPreco[];
  /** O catálogo está pronto para o checkout (nada faltando nem diferente). */
  pronto: boolean;
}

function statusHttp(erro: unknown): number | undefined {
  return (erro as { statusCode?: number } | null)?.statusCode;
}

async function acharProduto(stripe: ClienteCatalogo, id: string): Promise<ProdutoStripe | null> {
  try {
    return await stripe.products.retrieve(id);
  } catch (erro) {
    if (statusHttp(erro) === 404) return null;
    throw erro;
  }
}

async function conferirProduto(stripe: ClienteCatalogo, plano: PlanoPago, opcoes: OpcoesCatalogo): Promise<ItemProduto> {
  const configurado = opcoes.produtos[plano]?.trim() || undefined;
  const id = configurado ?? PRODUTO_PADRAO[plano];
  const variavel = plano === 'pro' ? 'STRIPE_PRODUTO_PRO' : 'STRIPE_PRODUTO_FLUENTE';
  const achado = await acharProduto(stripe, id);
  if (achado) {
    if (!achado.active) {
      throw new ErroCatalogo(`o produto ${id} está arquivado na Stripe: desarquive no Dashboard ou aponte ${variavel} para outro produto`);
    }
    return { plano, id, situacao: 'ok' };
  }
  // Um id escrito à mão que não existe é quase sempre engano (chave de outro modo, id com erro de digitação).
  // Criar um produto novo com ele só esconderia o engano.
  if (configurado) {
    throw new ErroCatalogo(`o produto ${id} (${variavel}) não existe nessa conta da Stripe: confira se a chave é do mesmo modo (teste ou real) em que o produto foi criado`);
  }
  if (opcoes.modo === 'conferir') return { plano, id, situacao: 'faltando' };
  // Com o id fixo, criar duas vezes é impossível: a segunda tentativa leva "já existe".
  await stripe.products.create({ id, name: NOME_DO_PRODUTO[plano], metadata: { plano } });
  return { plano, id, situacao: 'criado' };
}

async function conferirPreco(stripe: ClienteCatalogo, produto: ItemProduto, ciclo: Ciclo, opcoes: OpcoesCatalogo): Promise<ItemPreco> {
  const { plano } = produto;
  const precos = opcoes.precos ?? PRECOS;
  const chave = chavePreco(plano, ciclo);
  const valor = precos[plano][ciclo];
  const base = { chave, plano, ciclo, valor };

  const achados = await stripe.prices.list({ lookup_keys: [chave], active: true });
  const atual = achados.data.find((p) => p.lookup_key === chave);
  let problemas: string[] = [];
  if (atual) {
    problemas = divergenciasDoPreco(atual, { plano, ciclo, produtoId: produto.id }, precos);
    if (problemas.length === 0) return { ...base, id: atual.id, situacao: 'ok', problemas };
    if (opcoes.modo !== 'atualizar') return { ...base, id: atual.id, situacao: 'diferente', problemas };
  } else if (opcoes.modo === 'conferir') {
    return { ...base, id: null, situacao: 'faltando', problemas };
  }

  // Preço na Stripe não muda de valor: o certo é criar um novo e passar a chave para ele.
  // `transfer_lookup_key` tira a chave do preço antigo (que fica no catálogo para quem já assina por ele).
  const novo = await stripe.prices.create({
    currency: 'brl',
    unit_amount: valor,
    recurring: { interval: INTERVALO[ciclo] },
    product: produto.id,
    lookup_key: chave,
    transfer_lookup_key: true,
    nickname: `${NOME_DO_PRODUTO[plano]} ${ciclo}`,
    metadata: { plano, ciclo },
  });
  return { ...base, id: novo.id, situacao: atual ? 'atualizado' : 'criado', problemas: [] };
}

/**
 * Cria ou confere, na Stripe, os 2 produtos e os 4 preços do Inglês Desktop. Pode rodar quantas vezes
 * quiser: o que já está certo não é tocado. Os valores vêm de PRECOS, o mesmo lugar de onde o app e o
 * checkout leem.
 */
export async function sincronizarCatalogo(stripe: ClienteCatalogo, opcoes: OpcoesCatalogo): Promise<RelatorioCatalogo> {
  const produtos: ItemProduto[] = [];
  const precos: ItemPreco[] = [];
  for (const plano of PLANOS_PAGOS) {
    const produto = await conferirProduto(stripe, plano, opcoes);
    produtos.push(produto);
    for (const ciclo of CICLOS) precos.push(await conferirPreco(stripe, produto, ciclo, opcoes));
  }
  const pronto = produtos.every((p) => p.situacao !== 'faltando') && precos.every((p) => p.situacao !== 'faltando' && p.situacao !== 'diferente');
  return { produtos, precos, pronto };
}
