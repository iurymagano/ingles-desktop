/**
 * A parte do script `scripts/stripe-catalogo.ts` que decide o que fazer e o que escrever na tela.
 * Fica aqui, e não no script, para os testes poderem rodar com uma Stripe falsa.
 */
import { NOME_DO_PRODUTO, sincronizarCatalogo, type ClienteCatalogo, type ItemPreco, type ModoCatalogo, type RelatorioCatalogo } from './catalogo';

export interface EntradaCatalogoCli {
  argumentos: string[];
  ambiente: Record<string, string | undefined>;
  /** Cria o cliente da Stripe com a chave (a SDK de verdade no script, a falsa nos testes). */
  criarCliente: (chave: string) => ClienteCatalogo;
  escrever: (linha: string) => void;
}

export const AJUDA_CATALOGO = `Cria ou confere, na Stripe, os 2 produtos (Pro e Fluente) e os 4 preços (mensal e anual de cada um).
Os valores vêm de PRECOS em src/shared/api-servidor.ts. Pode rodar de novo: o que está certo não muda.

Uso (na pasta servidor/):
  npm run catalogo                  cria o que falta e confere o resto
  npm run catalogo -- --conferir    só confere, sem criar nada (sai com erro se algo estiver faltando)
  npm run catalogo -- --atualizar   também troca por um preço novo o que estiver com valor diferente
  npm run catalogo -- --producao    deixa usar a chave do modo real (sk_live_...); sem isso, só chave de teste

Variáveis (do ambiente ou do .env): STRIPE_SECRET_KEY e, se já tiver os produtos,
STRIPE_PRODUTO_PRO e STRIPE_PRODUTO_FLUENTE. Sem os ids dos produtos, o script cria os produtos.`;

function reais(centavos: number): string {
  return `R$ ${Math.floor(centavos / 100)},${String(centavos % 100).padStart(2, '0')}`;
}

/** Tira da mensagem qualquer coisa parecida com uma chave da Stripe, e a própria chave se aparecer por inteiro. */
function ocultar(texto: string, chave: string): string {
  const semChave = chave ? texto.split(chave).join('***') : texto;
  return semChave.replace(/\b(?:sk|rk|pk|whsec)_(?:live_|test_)?\S*/g, '***');
}

const ROTULO_PRODUTO = { ok: 'ok', criado: 'criado agora', faltando: 'FALTANDO' } as const;
const ROTULO_PRECO = { ok: 'ok', criado: 'criado agora', atualizado: 'trocado por um preço novo', faltando: 'FALTANDO', diferente: 'DIFERENTE do contrato' } as const;

function descreverPreco(item: ItemPreco): string {
  const por = item.ciclo === 'mensal' ? 'mês' : 'ano';
  const id = item.id ? `  ${item.id}` : '';
  return `  ${item.chave.padEnd(15)} ${`${reais(item.valor)} por ${por}`.padEnd(18)} ${ROTULO_PRECO[item.situacao]}${id}`;
}

function mostrar(relatorio: RelatorioCatalogo, escrever: (linha: string) => void): void {
  escrever('Produtos');
  for (const p of relatorio.produtos) escrever(`  ${NOME_DO_PRODUTO[p.plano].padEnd(24)} ${p.id}  ${ROTULO_PRODUTO[p.situacao]}`);
  escrever('Preços');
  for (const p of relatorio.precos) {
    escrever(descreverPreco(p));
    for (const problema of p.problemas) escrever(`      - ${problema}`);
  }
}

/** Devolve o código de saída: 0 catálogo pronto, 1 faltando ou diferente (ou a Stripe recusou), 2 uso errado. */
export async function rodarCatalogo(entrada: EntradaCatalogoCli): Promise<number> {
  const { argumentos, ambiente, escrever } = entrada;
  const conhecidos = new Set(['--conferir', '--atualizar', '--producao', '--ajuda']);
  const desconhecido = argumentos.find((a) => !conhecidos.has(a));
  if (desconhecido) {
    escrever(`Opção desconhecida: ${desconhecido}\n\n${AJUDA_CATALOGO}`);
    return 2;
  }
  if (argumentos.includes('--ajuda')) {
    escrever(AJUDA_CATALOGO);
    return 0;
  }
  if (argumentos.includes('--conferir') && argumentos.includes('--atualizar')) {
    escrever('Use --conferir (só olha) ou --atualizar (troca preços), não os dois juntos.');
    return 2;
  }
  const modo: ModoCatalogo = argumentos.includes('--conferir') ? 'conferir' : argumentos.includes('--atualizar') ? 'atualizar' : 'criar';

  const chave = (ambiente.STRIPE_SECRET_KEY ?? '').trim();
  if (!chave) {
    escrever('Falta STRIPE_SECRET_KEY (a chave secreta da Stripe, do modo de teste). Coloque no .env desta pasta ou no ambiente.');
    return 2;
  }
  // Nunca imprimimos a chave: só dizemos de que modo ela é.
  const real = /^(?:sk|rk)_live_/.test(chave);
  if (!real && !/^(?:sk|rk)_test_/.test(chave)) {
    escrever('STRIPE_SECRET_KEY não parece uma chave secreta da Stripe (deve começar com sk_test_ ou sk_live_).');
    return 2;
  }
  if (real && !argumentos.includes('--producao')) {
    escrever('A chave é do modo REAL da Stripe. Este script cria produtos e preços de verdade; para seguir, repita com --producao. Para testar, use a chave de teste (sk_test_...).');
    return 2;
  }

  escrever(`Stripe no modo ${real ? 'REAL' : 'de teste'}. ${modo === 'conferir' ? 'Só conferindo, nada será criado.' : modo === 'atualizar' ? 'Criando o que falta e trocando os preços diferentes.' : 'Criando o que falta.'}\n`);

  let relatorio: RelatorioCatalogo;
  try {
    relatorio = await sincronizarCatalogo(entrada.criarCliente(chave), {
      modo,
      produtos: { pro: ambiente.STRIPE_PRODUTO_PRO, fluente: ambiente.STRIPE_PRODUTO_FLUENTE },
    });
  } catch (erro) {
    const status = (erro as { statusCode?: number } | null)?.statusCode;
    const mensagem = erro instanceof Error ? ocultar(erro.message, chave) : 'erro desconhecido';
    escrever(`Não deu certo${status ? ` (a Stripe respondeu ${status})` : ''}: ${mensagem}`);
    return 1;
  }

  mostrar(relatorio, escrever);
  escrever('');
  if (!relatorio.pronto) {
    const diferente = relatorio.precos.some((p) => p.situacao === 'diferente');
    escrever(
      diferente
        ? 'O catálogo ainda não bate com o contrato. Se o valor novo é o certo, rode de novo com --atualizar (o preço antigo continua na Stripe, para quem já assina por ele).'
        : 'O catálogo está incompleto. Rode "npm run catalogo" para criar o que falta.',
    );
    return 1;
  }
  escrever('Catálogo pronto. Confira que estas variáveis estão no .env do servidor e na Vercel:');
  for (const p of relatorio.produtos) escrever(`${p.plano === 'pro' ? 'STRIPE_PRODUTO_PRO' : 'STRIPE_PRODUTO_FLUENTE'}=${p.id}`);
  escrever('\nFalta só ligar, no portal do cliente, a troca de plano entre estes preços (README, passo "Portal do cliente").');
  return 0;
}
