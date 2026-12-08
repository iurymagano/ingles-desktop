import type { PermissaoMicrofone } from '../shared/tipos';

/** O pedaço de `systemPreferences` que usamos (injetado para poder testar sem o Electron). */
export interface PermissoesDoSistema {
  getMediaAccessStatus(tipo: 'microphone'): string;
  askForMediaAccess?(tipo: 'microphone'): Promise<boolean>;
}

/**
 * Decide se dá para gravar. No macOS o sistema só mostra o pedido uma vez ("not-determined"): se já
 * foi negado, só nas Ajustes do Sistema. No Windows o sistema só informa (não há como pedir pelo app).
 * No Linux não há camada de permissão do sistema; quem responde é o próprio getUserMedia.
 * Só é chamado ao clicar no botão do microfone, nunca na abertura do app.
 */
export async function pedirPermissaoMicrofone(opcoes: {
  plataforma: string;
  sistema: PermissoesDoSistema;
  /** INGLES_FALA=falsa: nos testes não se pergunta nada ao sistema. */
  falsa?: boolean;
}): Promise<PermissaoMicrofone> {
  if (opcoes.falsa) return 'liberado';
  if (opcoes.plataforma !== 'darwin' && opcoes.plataforma !== 'win32') return 'liberado';
  const status = opcoes.sistema.getMediaAccessStatus('microphone');
  if (status === 'granted') return 'liberado';
  if (status === 'denied') return 'negado';
  if (status === 'restricted') return 'indisponivel';
  if (opcoes.plataforma === 'darwin' && opcoes.sistema.askForMediaAccess) {
    return (await opcoes.sistema.askForMediaAccess('microphone')) ? 'liberado' : 'negado';
  }
  // "not-determined"/"unknown" no Windows: deixa o getUserMedia tentar.
  return 'liberado';
}

export interface PedidoPermissao {
  permissao: string;
  /** `details.mediaTypes` do pedido, ou `[details.mediaType]` na checagem. */
  tipos: readonly string[] | undefined;
  /** O pedido veio da janela do chat (a única que usa o microfone). */
  doChat: boolean;
  quadroPrincipal?: boolean | undefined;
}

/**
 * Única permissão que o app concede: gravar áudio (nada de câmera, notificações, tela...), e só para a
 * janela do chat. Todo o resto continua negado.
 */
export function permissaoConcedida(p: PedidoPermissao): boolean {
  if (p.permissao !== 'media' || !p.doChat) return false;
  if (p.quadroPrincipal === false) return false;
  return !!p.tipos && p.tipos.length > 0 && p.tipos.every((t) => t === 'audio');
}
