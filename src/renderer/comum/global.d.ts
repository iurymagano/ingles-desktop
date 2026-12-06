import type { ApiIngles } from '../../shared/tipos';

declare global {
  interface Window {
    /** Exposta pelo preload (contextBridge). Só existe dentro do app. */
    ingles: ApiIngles;
  }
}

export {};
