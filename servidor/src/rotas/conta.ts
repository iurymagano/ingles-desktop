import type { Hono } from 'hono';
import {
  ERRO_ENTRADA,
  ERRO_ENTRADA_CORRECAO,
  ROTAS,
  type RespostaConversar,
  type RespostaCorrigir,
  type RespostaExcluirConta,
  type RespostaExplicar,
  normalizarEntrada,
  normalizarPedidoConversa,
  normalizarTextoCorrecao,
} from '../app-compartilhado';
import type { Dependencias } from '../deps';
import { ErroApi } from '../erros';
import { excluirConta, montarConta } from '../servicos/conta';
import { executarPedido } from '../servicos/tutor';
import { type Ambiente, exigirLogin, lerJson } from './contexto';

export function rotasConta(app: Hono<Ambiente>, deps: Dependencias): void {
  const login = exigirLogin(deps);

  app.get(ROTAS.conta.caminho, login, async (c) => c.json(await montarConta(deps, c.get('conta'))));

  app.delete(ROTAS.excluirConta.caminho, login, async (c) => {
    await excluirConta(deps, c.get('conta'));
    const corpo: RespostaExcluirConta = { excluida: true };
    return c.json(corpo);
  });

  // Entrada inválida responde 400 ANTES de contar o pedido.
  app.post(ROTAS.explicar.caminho, login, async (c) => {
    const texto = normalizarEntrada((await lerJson(c)).texto);
    if (!texto) throw new ErroApi('entrada_invalida', ERRO_ENTRADA.mensagem);
    const corpo: RespostaExplicar = await executarPedido(deps, c.get('conta'), 'explicar', (modelo) =>
      deps.tutor.explicar(texto, modelo),
    );
    return c.json(corpo);
  });

  app.post(ROTAS.conversar.caminho, login, async (c) => {
    const pedido = normalizarPedidoConversa((await lerJson(c)).pedido);
    if (!pedido) throw new ErroApi('entrada_invalida', ERRO_ENTRADA.mensagem);
    const corpo: RespostaConversar = await executarPedido(deps, c.get('conta'), 'conversar', (modelo) =>
      deps.tutor.conversar(pedido, modelo),
    );
    return c.json(corpo);
  });

  app.post(ROTAS.corrigir.caminho, login, async (c) => {
    const texto = normalizarTextoCorrecao((await lerJson(c)).texto);
    if (!texto) throw new ErroApi('entrada_invalida', ERRO_ENTRADA_CORRECAO.mensagem);
    const corpo: RespostaCorrigir = await executarPedido(deps, c.get('conta'), 'corrigir', (modelo) =>
      deps.tutor.corrigir(texto, modelo),
    );
    return c.json(corpo);
  });
}
