import Anthropic from '@anthropic-ai/sdk';
import type { ErroTutor } from '../../shared/tipos';

export const ERRO_SEM_CHAVE: ErroTutor = {
  codigo: 'sem-chave',
  mensagem: 'Falta a chave da API do Claude. Abra as Preferências e cole a sua chave para eu poder explicar as frases.',
  tentarDeNovo: false,
};

export const ERRO_PRECISA_ENTRAR: ErroTutor = {
  codigo: 'precisa-entrar',
  mensagem: 'Entre na sua conta para usar o tutor. O plano Grátis não custa nada.',
  tentarDeNovo: false,
};

export const ERRO_ENTRADA: ErroTutor = {
  codigo: 'entrada-invalida',
  mensagem: 'Escreva uma frase de até 500 caracteres para eu explicar.',
  tentarDeNovo: false,
};

export const ERRO_ENTRADA_CORRECAO: ErroTutor = {
  codigo: 'entrada-invalida',
  mensagem: 'Escreva um texto de até 1000 caracteres para eu corrigir.',
  tentarDeNovo: false,
};

export const ERRO_RESPOSTA: ErroTutor = {
  codigo: 'resposta-invalida',
  mensagem: 'Recebi uma resposta fora do formato esperado. Tente de novo.',
  tentarDeNovo: true,
};

export const ERRO_RECUSA: ErroTutor = {
  codigo: 'recusa',
  mensagem: 'Não consegui explicar essa frase. Tente reescrever com outras palavras.',
  tentarDeNovo: false,
};

/** Converte qualquer erro (do SDK ou não) em uma mensagem amigável em pt-BR, sem detalhes sensíveis. */
export function mapearErro(erro: unknown): ErroTutor {
  if (erro instanceof Anthropic.APIConnectionTimeoutError) {
    return {
      codigo: 'timeout',
      mensagem: 'A resposta demorou demais. Confira sua conexão e tente de novo.',
      tentarDeNovo: true,
    };
  }
  if (erro instanceof Anthropic.APIConnectionError) {
    return {
      codigo: 'rede',
      mensagem: 'Não consegui falar com o Claude. Confira sua conexão e tente de novo.',
      tentarDeNovo: true,
    };
  }
  const status = (erro as { status?: unknown } | null)?.status;
  if (typeof status === 'number') {
    if (status === 401 || status === 403) {
      return {
        codigo: 'chave-invalida',
        mensagem: 'A chave da API não foi aceita. Confira a chave nas Preferências.',
        tentarDeNovo: false,
      };
    }
    if (status === 404) {
      return {
        codigo: 'modelo',
        mensagem: 'O modelo configurado não foi encontrado. Escolha outro nas Preferências.',
        tentarDeNovo: false,
      };
    }
    if (status === 402) {
      return {
        codigo: 'limite',
        mensagem: 'A conta da API está sem saldo. Confira o plano no painel da Anthropic.',
        tentarDeNovo: false,
      };
    }
    if (status === 408) {
      return { codigo: 'timeout', mensagem: 'A resposta demorou demais. Tente de novo.', tentarDeNovo: true };
    }
    if (status === 429 || status === 529) {
      return {
        codigo: 'limite',
        mensagem: 'O Claude está com muitas requisições agora. Espere um instante e tente de novo.',
        tentarDeNovo: true,
      };
    }
    if (status >= 500) {
      return {
        codigo: 'rede',
        mensagem: 'O serviço do Claude está instável agora. Tente de novo em instantes.',
        tentarDeNovo: true,
      };
    }
    if (status === 400) {
      const tipo = (erro as { type?: unknown }).type;
      if (tipo === 'invalid_request_error' && /model/i.test((erro as Error).message ?? '')) {
        return {
          codigo: 'modelo',
          mensagem: 'O modelo configurado não aceitou o pedido. Escolha outro nas Preferências.',
          tentarDeNovo: false,
        };
      }
    }
  }
  return {
    codigo: 'desconhecido',
    mensagem: 'Algo deu errado ao falar com o Claude. Tente de novo.',
    tentarDeNovo: true,
  };
}
