// O que as telas sabem sobre uma versão nova do app (o download e a instalação ficam no processo principal).

export type TipoAtualizacao =
  /** Nada a fazer. */
  | 'nenhuma'
  /** Mac sem assinatura da Apple: o app só avisa; baixar é abrir a página da versão no navegador. */
  | 'baixar'
  /** Windows e Linux: a versão nova está sendo baixada em segundo plano (só o menu da bandeja mostra, sem clique). */
  | 'baixando'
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

/** Texto da faixa de aviso no chat. null = sem faixa (nenhuma versão nova). */
export function textoDaFaixa(e: EstadoAtualizacao): { texto: string; botao: string } | null {
  // Baixando: o aviso só aparece quando houver o que fazer (Reiniciar para atualizar).
  if (e.tipo === 'nenhuma' || e.tipo === 'baixando' || !e.versao) return null;
  if (e.tipo === 'baixar') return { texto: `Versão ${e.versao} disponível.`, botao: 'Baixar' };
  return { texto: `Versão ${e.versao} pronta para instalar.`, botao: 'Reiniciar para atualizar' };
}
