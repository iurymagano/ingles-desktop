import { CANAL } from '../shared/canais';
import { prepararTextoCopiado } from '../shared/atalho';

/** O que precisamos da janela do chat (nos testes entra uma falsa). */
export interface JanelaDoChat {
  /** A página já carregou, então já está ouvindo o canal de explicar? */
  pronta(): boolean;
  enviar(canal: string, texto: string): void;
}

export interface OpcoesExplicar {
  /** Abre (ou traz para a frente) o chat. Deve criar a janela se ela não existir. */
  abrirChat(): void;
  /** O chat de agora, ou null se a janela ainda não existia antes de `abrirChat`. */
  janelaChat(): JanelaDoChat | null;
  /** Texto da área de transferência (no Electron 45 a leitura é assíncrona). */
  lerAreaDeTransferencia(): Promise<string>;
}

/**
 * O que o atalho global faz: abre o chat e pede que ele explique o texto copiado.
 * Sem texto copiado só abre o chat.
 */
export class ExplicarCopiado {
  private pendente: string | null = null;

  constructor(private readonly o: OpcoesExplicar) {}

  async disparar(): Promise<void> {
    // Se a leitura falhar, o atalho ainda abre o chat (só não há o que explicar).
    const copiado = await this.o.lerAreaDeTransferencia().catch(() => '');
    const texto = prepararTextoCopiado(copiado);
    const janelaAntes = this.o.janelaChat();
    // Um chat que já estava carregado recebe na hora; um recém-criado busca o texto quando terminar de montar.
    const jaPronta = janelaAntes?.pronta() === true;
    this.o.abrirChat();
    if (texto === null) return;
    if (jaPronta) janelaAntes?.enviar(CANAL.atalhoExplicar, texto);
    else this.pendente = texto;
  }

  /** O chat que acabou de abrir pergunta se ficou algo para explicar (e o texto não é entregue duas vezes). */
  pegarPendente(): string | null {
    const texto = this.pendente;
    this.pendente = null;
    return texto;
  }
}
