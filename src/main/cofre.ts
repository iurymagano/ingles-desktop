/** Cofre de segredos. No app de verdade é o `safeStorage` do Electron; nos testes, um falso. */
export interface Cofre {
  /** false = não dá para guardar segredo com segurança neste sistema. */
  disponivel(): boolean;
  cifrar(texto: string): Buffer;
  decifrar(dados: Buffer): string;
}

/** Subconjunto do `safeStorage` do Electron que usamos (facilita testar). */
export interface SafeStorageLike {
  isEncryptionAvailable(): boolean;
  encryptString(texto: string): Buffer;
  decryptString(dados: Buffer): string;
  /** Só existe no Linux. 'basic_text' significa que não há keyring e a "cifra" é só texto simples. */
  getSelectedStorageBackend?(): string;
}

export function cofreDoElectron(safe: SafeStorageLike, plataforma: NodeJS.Platform = process.platform): Cofre {
  return {
    disponivel() {
      try {
        if (!safe.isEncryptionAvailable()) return false;
        if (plataforma === 'linux') {
          const backend = safe.getSelectedStorageBackend?.() ?? 'basic_text';
          if (backend === 'basic_text' || backend === 'unknown') return false;
        }
        return true;
      } catch {
        return false;
      }
    },
    cifrar: (t) => safe.encryptString(t),
    decifrar: (d) => safe.decryptString(d),
  };
}

/**
 * Cofre FALSO, só para testes (INGLES_COFRE=falso): não cifra nada de verdade. Evita o pedido
 * de senha do Keychain durante o e2e. Nunca é usado fora do modo de teste.
 */
export function cofreDeTeste(disponivel = true): Cofre {
  return {
    disponivel: () => disponivel,
    cifrar: (t) => Buffer.from(`teste:${t}`, 'utf8'),
    decifrar: (d) => d.toString('utf8').replace(/^teste:/, ''),
  };
}
