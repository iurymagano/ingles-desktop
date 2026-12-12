// Teste de fumaça do app empacotado (usado pelo CI de release, ver scripts/fumaca.cjs).
// Liga com INGLES_FUMACA=1 junto de INGLES_TESTE=1 e INGLES_TESTE_OCULTO=1: o app abre sem aparecer, confere que o chat
// carregou e que os módulos nativos do pacote (onnxruntime-node, sharp) funcionam, escreve FUMACA_OK e se fecha sozinho.
// Qualquer falha escreve FUMACA_FALHOU com o motivo e sai com código 1. Nada aqui toca em conta, chave ou rede.
import { resumoSeguroDeErro } from './tutor/sanitizar';

export const MARCA_OK = 'FUMACA_OK';
export const MARCA_FALHA = 'FUMACA_FALHOU';

export interface PaginaFumaca {
  /** Roda um trecho no renderer e devolve o resultado. */
  executar: (codigo: string) => Promise<unknown>;
  carregando: () => boolean;
}

export interface DependenciasFumaca {
  /** A página do chat (null enquanto a janela ainda não existe). */
  pagina: () => PaginaFumaca | null;
  /** Carrega os módulos nativos do pacote; lança se algum não abrir. */
  carregarNativos: () => Promise<void>;
  escrever: (linha: string) => void;
  sair: (codigo: number) => void;
  /** Espera entre uma checagem e outra (ms). */
  intervaloMs?: number;
  /** Tempo máximo esperando o chat carregar (ms). */
  limiteMs?: number;
  agora?: () => number;
  esperar?: (ms: number) => Promise<void>;
}

/** Trecho que roda no renderer: a ponte do preload existe e a tela do chat foi desenhada. */
export const VERIFICACAO_DA_PAGINA =
  "typeof window.ingles === 'object' && window.ingles !== null && (document.getElementById('app')?.childElementCount ?? 0) > 0";

export async function rodarFumaca(d: DependenciasFumaca): Promise<boolean> {
  const intervalo = d.intervaloMs ?? 250;
  const limite = d.limiteMs ?? 30_000;
  const agora = d.agora ?? Date.now;
  const esperar = d.esperar ?? ((ms: number) => new Promise<void>((resolver) => setTimeout(resolver, ms)));
  const falhar = (motivo: string): false => {
    d.escrever(`${MARCA_FALHA}: ${motivo}`);
    d.sair(1);
    return false;
  };

  try {
    const inicio = agora();
    let pronta = false;
    while (!pronta) {
      const pagina = d.pagina();
      if (pagina && !pagina.carregando()) pronta = (await pagina.executar(VERIFICACAO_DA_PAGINA)) === true;
      if (pronta) break;
      if (agora() - inicio >= limite) return falhar('o chat não carregou a tempo (sem ponte do preload ou tela vazia)');
      await esperar(intervalo);
    }
    await d.carregarNativos();
  } catch (erro) {
    return falhar(resumoSeguroDeErro(erro));
  }
  d.escrever(MARCA_OK);
  d.sair(0);
  return true;
}
