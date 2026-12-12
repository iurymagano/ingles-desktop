import type { Hono } from 'hono';
import { ROTAS, type RespostaCodigo, type RespostaEntrar, type RespostaRenovar } from '../app-compartilhado';
import type { Dependencias } from '../deps';
import { ErroApi, MENSAGENS } from '../erros';
import { LIMITE_CODIGO, LIMITE_FALHAS_ENTRAR, LIMITE_FALHAS_RENOVAR } from '../planos';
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

    // Depois de 5 códigos errados para o mesmo e-mail, nem o código certo vale até o bloqueio passar.
    const chave = hashChave(deps, 'entrar-email', email);
    const espera = await deps.banco.esperaDoBloqueio(chave, deps.agora());
    if (espera > 0) throw new ErroApi('muitas_tentativas', MENSAGENS.muitosCodigosErrados, { esperarSegundos: espera });

    let entrada;
    try {
      entrada = await deps.auth.entrar(email, codigo);
    } catch (erro) {
      // Só o código errado conta; falha do Auth, da rede ou do próprio limite do Auth não.
      if (erro instanceof ErroApi && erro.codigo === 'codigo_invalido') {
        const bloqueio = await deps.banco.registrarFalha(chave, deps.agora(), LIMITE_FALHAS_ENTRAR);
        if (bloqueio > 0) {
          deps.log('aviso', 'login_bloqueado');
          throw new ErroApi('muitas_tentativas', MENSAGENS.muitosCodigosErrados, { esperarSegundos: bloqueio });
        }
      }
      throw erro;
    }
    await deps.banco.limparFalhas(chave);
    const { usuario, sessao } = entrada;
    const registro = await deps.banco.garantirConta(usuario.id, usuario.email);
    const resposta: RespostaEntrar = { sessao, conta: await montarConta(deps, registro) };
    deps.log('info', 'login', { conta: usuario.id });
    return c.json(resposta);
  });

  app.post(ROTAS.renovar.caminho, async (c) => {
    const token = (await lerJson(c)).tokenRenovacao;
    if (typeof token !== 'string' || !token) throw new ErroApi('entrada_invalida', MENSAGENS.pedidoInvalido);

    // Limite por IP para quem fica tentando tokens inválidos; sem IP conhecido não há como limitar.
    const ip = obterIp(c, deps);
    const chave = ip ? hashChave(deps, 'renovar-ip', ip) : null;
    if (chave) {
      const espera = await deps.banco.esperaDoBloqueio(chave, deps.agora());
      if (espera > 0) throw new ErroApi('muitas_tentativas', MENSAGENS.muitasRenovacoesInvalidas, { esperarSegundos: espera });
    }
    let renovada;
    try {
      renovada = await deps.auth.renovar(token);
    } catch (erro) {
      if (chave && erro instanceof ErroApi && erro.codigo === 'nao_autenticado') {
        const bloqueio = await deps.banco.registrarFalha(chave, deps.agora(), LIMITE_FALHAS_RENOVAR);
        if (bloqueio > 0) {
          deps.log('aviso', 'renovacao_bloqueada');
          throw new ErroApi('muitas_tentativas', MENSAGENS.muitasRenovacoesInvalidas, { esperarSegundos: bloqueio });
        }
      }
      throw erro;
    }
    const resposta: RespostaRenovar = { sessao: renovada.sessao };
    return c.json(resposta);
  });

  app.post(ROTAS.sair.caminho, exigirLogin(deps), async (c) => {
    await deps.auth.sair(c.get('token'));
    return c.json({ saiu: true });
  });
}
