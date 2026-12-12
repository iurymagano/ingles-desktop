import type { Hono } from 'hono';
import { ROTAS, type RespostaCodigo, type RespostaEntrar, type RespostaRenovar } from '../app-compartilhado';
import type { Dependencias } from '../deps';
import { ErroApi, MENSAGENS } from '../erros';
import { LIMITE_CODIGO } from '../planos';
import { montarConta } from '../servicos/conta';
import { type Ambiente, exigirLogin, hashChave, lerJson, normalizarEmail, obterIp } from './contexto';

export function rotasAuth(app: Hono<Ambiente>, deps: Dependencias): void {
  app.post(ROTAS.pedirCodigo.caminho, async (c) => {
    const email = normalizarEmail((await lerJson(c)).email);
    if (!email) throw new ErroApi('entrada_invalida', MENSAGENS.emailInvalido);

    const ip = obterIp(c, deps);
    const chaves = [hashChave(deps, 'email', email), ...(ip ? [hashChave(deps, 'ip', ip)] : [])];
    const tentativa = await deps.banco.registrarTentativaCodigo(chaves, deps.agora(), LIMITE_CODIGO);
    if (!tentativa.permitido) {
      throw new ErroApi(
        'muitas_tentativas',
        tentativa.motivo === 'minuto' ? MENSAGENS.muitosCodigosMinuto : MENSAGENS.muitosCodigosHora,
        { esperarSegundos: tentativa.esperarSegundos },
      );
    }

    // Responde igual tenha o e-mail conta ou não: quem pede o código não descobre quem já usa o app.
    await deps.auth.enviarCodigo(email);
    const corpo: RespostaCodigo = { enviado: true };
    return c.json(corpo);
  });

  app.post(ROTAS.entrar.caminho, async (c) => {
    const corpo = await lerJson(c);
    const email = normalizarEmail(corpo.email);
    if (!email) throw new ErroApi('entrada_invalida', MENSAGENS.emailInvalido);
    const codigo = typeof corpo.codigo === 'string' ? corpo.codigo.trim() : '';
    if (!/^\d{6}$/.test(codigo)) throw new ErroApi('codigo_invalido', MENSAGENS.codigoInvalido);

    const { usuario, sessao } = await deps.auth.entrar(email, codigo);
    const registro = await deps.banco.garantirConta(usuario.id, usuario.email);
    const resposta: RespostaEntrar = { sessao, conta: await montarConta(deps, registro) };
    deps.log('info', 'login', { conta: usuario.id });
    return c.json(resposta);
  });

  app.post(ROTAS.renovar.caminho, async (c) => {
    const token = (await lerJson(c)).tokenRenovacao;
    if (typeof token !== 'string' || !token) throw new ErroApi('entrada_invalida', MENSAGENS.pedidoInvalido);
    const { sessao } = await deps.auth.renovar(token);
    const resposta: RespostaRenovar = { sessao };
    return c.json(resposta);
  });

  app.post(ROTAS.sair.caminho, exigirLogin(deps), async (c) => {
    await deps.auth.sair(c.get('token'));
    return c.json({ saiu: true });
  });
}
