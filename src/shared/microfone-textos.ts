// Textos do treino de pronúncia que dependem de estado (plataforma, nota). Puros, para testar.
import type { PermissaoMicrofone, Plataforma } from './tipos';

/** Onde o usuário libera o microfone, no jeito de cada sistema. */
function caminhoDasConfiguracoes(plataforma: Plataforma): string {
  switch (plataforma) {
    case 'darwin':
      return 'Ajustes do Sistema, Privacidade e Segurança, Microfone';
    case 'win32':
      return 'Configurações, Privacidade e segurança, Microfone';
    default:
      return 'as configurações de privacidade e som do seu sistema';
  }
}

export interface AvisoMicrofone {
  titulo: string;
  texto: string;
}

/** Mensagem para quando o microfone não pode ser usado. */
export function avisoDePermissao(perm: Exclude<PermissaoMicrofone, 'liberado'>, plataforma: Plataforma): AvisoMicrofone {
  if (perm === 'negado') {
    return {
      titulo: 'Microfone bloqueado',
      texto: `O app não tem permissão para usar o microfone. Libere em ${caminhoDasConfiguracoes(plataforma)} e tente de novo.`,
    };
  }
  return {
    titulo: 'Sem microfone',
    texto: 'Não encontrei um microfone neste computador. Conecte um (ou escolha a entrada de som do sistema) e tente de novo.',
  };
}

/** Frase ao lado da nota ("palavras bem pronunciadas"), no singular quando só há uma. */
export function legendaDaNota(certas: number, total: number): string {
  if (total === 1) return certas === 1 ? 'palavra bem pronunciada' : 'palavra para treinar';
  if (certas === total) return 'palavras bem pronunciadas. Tudo certo!';
  return certas === 1 ? 'palavra bem pronunciada' : 'palavras bem pronunciadas';
}

/** Mensagem do download do modelo de reconhecimento (primeira vez). */
export function textoDoModelo(estado: 'baixando' | 'carregando' | 'pronta' | 'indisponivel', pct?: number): string | null {
  if (estado === 'baixando') {
    return pct !== undefined && pct > 0 ? `Baixando o modelo de reconhecimento (${Math.round(pct)}%)` : 'Baixando o modelo de reconhecimento';
  }
  if (estado === 'carregando') return 'Preparando o reconhecimento de fala';
  return null;
}
