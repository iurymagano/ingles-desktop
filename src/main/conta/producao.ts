import { SERVIDOR_PLACEHOLDER } from './url';

/** Trocada na hora do build por `INGLES_SERVIDOR_URL_BUILD` (electron.vite.config.ts). Nos testes de unidade não existe. */
declare const __SERVIDOR_URL_PRODUCAO__: string | undefined;

export const SERVIDOR_PRODUCAO: string =
  typeof __SERVIDOR_URL_PRODUCAO__ === 'string' && __SERVIDOR_URL_PRODUCAO__ !== '' ? __SERVIDOR_URL_PRODUCAO__ : SERVIDOR_PLACEHOLDER;
