// O que as telas sabem sobre uma versão nova do app (o download e a instalação ficam no processo principal).

export type TipoAtualizacao =
  /** Nada a fazer. */
  | 'nenhuma'
  /** Mac sem assinatura da Apple: o app só avisa; baixar é abrir a página da versão no navegador. */
  | 'baixar'
  /** Windows e Linux: a versão já foi baixada, falta reiniciar para instalar. */
  | 'reiniciar';

export interface EstadoAtualizacao {
  tipo: TipoAtualizacao;
  /** Número da versão nova (ex.: 1.2.0). null quando `tipo` é 'nenhuma'. */
  versao: string | null;
  /** Texto do botão e do item da bandeja. null quando `tipo` é 'nenhuma'. */
  rotulo: string | null;
}

export const SEM_ATUALIZACAO: EstadoAtualizacao = { tipo: 'nenhuma', versao: null, rotulo: null };
