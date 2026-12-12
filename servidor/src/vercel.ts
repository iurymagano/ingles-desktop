import { getRequestListener } from '@hono/node-server';
import { Hono } from 'hono';
import { criarApp } from './app';
import { ErroConfig } from './config';
import { ErroApi, MENSAGENS } from './erros';
import { criarDependenciasProducao } from './fabrica';
import { criarLog } from './log';

/** Entrada da Vercel. O app é montado uma vez por instância; se faltar variável, responde 503 e loga só os nomes. */
const log = criarLog();

function montar(): Hono {
  try {
    return criarApp(criarDependenciasProducao(process.env, log)) as unknown as Hono;
  } catch (erro) {
    log('erro', 'config_invalida', { faltando: erro instanceof ErroConfig ? erro.faltando.join(',') : 'erro ao montar o servidor' });
    const indisponivel = new Hono();
    indisponivel.all('*', (c) => c.json(new ErroApi('indisponivel', MENSAGENS.indisponivel).corpo(), 503));
    return indisponivel;
  }
}

/** Função Node da Vercel: recebe (req, res), com o corpo CRU (o webhook precisa dele). */
export default getRequestListener(montar().fetch);
