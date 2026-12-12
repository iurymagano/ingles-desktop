import type { Hono } from 'hono';
import { ROTAS, type RespostaCodigo, type RespostaEntrar, type RespostaRenovar } from '../app-compartilhado';
import type { Dependencias } from '../deps';
import { ErroApi, MENSAGENS } from '../erros';
import {
  LIMITE_CODIGO,
  LIMITE_FALHAS_ENTRAR_EMAIL,
  LIMITE_FALHAS_ENTRAR_IP,
  LIMITE_FALHAS_ENTRAR_PAR,
  LIMITE_FALHAS_RENOVAR,
} from '../planos';
import type { LimiteFalhas } from '../banco/interface';
import { montarConta } from '../servicos/conta';
import { type Ambiente, exigirLogin, hashChave, lerJson, normalizarEmail, obterIp } from './contexto';

interface RegraDeFalhas {
  chave: string;
  limite: LimiteFalhas;
  mensagem: string;
}

/**
 * Os limites de código errado de um login. O par e-mail + IP vem sempre; sem IP conhecido o par vira "e-mail sem IP"
 * (continua valendo 5 erros em 15 minutos) e só o limite por IP fica de fora.
 */
function regrasDeFalhas(deps: Dependencias, email: string, ip: string | null): RegraDeFalhas[] {
  return [
    { chave: hashChave(deps, 'entrar-par', `${email}|${ip ?? 'sem-ip'}`), limite: LIMITE_FALHAS_ENTRAR_PAR, mensagem: MENSAGENS.muitosCodigosErrados },
    { chave: hashChave(deps, 'entrar-email', email), limite: LIMITE_FALHAS_ENTRAR_EMAIL, mensagem: MENSAGENS.muitosCodigosErradosHora },
    ...(ip ? [{ chave: hashChave(deps, 'entrar-ip', ip), limite: LIMITE_FALHAS_ENTRAR_IP, mensagem: MENSAGENS.muitosCodigosErradosHora }] : []),
  ];
}

/** Das esperas (0 = livre) devolve a maior, com a mensagem da regra dela; null se todas estão livres. */
function maiorEspera(esperas: Array<{ regra: RegraDeFalhas; segundos: number }>): { regra: RegraDeFalhas; segundos: number } | null {
  let pior: { regra: RegraDeFalhas; segundos: number } | null = null;
  for (const e of esperas) if (e.segundos > 0 && (!pior || e.segundos > pior.segundos)) pior = e;
  return pior;
}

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
    // Código novo (o antigo deixa de valer): os palpites errados contra ele não contam mais para este e-mail neste IP.
    // Os tetos por e-mail e por IP seguem, e os pedidos de código têm limite próprio.
    await deps.banco.limparFalhas(regrasDeFalhas(deps, email, ip)[0]!.chave);
    const corpo: RespostaCodigo = { enviado: true };
    return c.json(corpo);
  });

  app.post(ROTAS.entrar.caminho, async (c) => {
    const corpo = await lerJson(c);
    const email = normalizarEmail(corpo.email);
    if (!email) throw new ErroApi('entrada_invalida', MENSAGENS.emailInvalido);
    const codigo = typeof corpo.codigo === 'string' ? corpo.codigo.trim() : '';
    if (!/^\d{6}$/.test(codigo)) throw new ErroApi('codigo_invalido', MENSAGENS.codigoInvalido);

    // Com qualquer um dos limites estourado, nem o código certo vale até o bloqueio passar.
    const regras = regrasDeFalhas(deps, email, obterIp(c, deps));
    const bloqueada = maiorEspera(
      await Promise.all(regras.map(async (regra) => ({ regra, segundos: await deps.banco.esperaDoBloqueio(regra.chave, deps.agora()) }))),
    );
    if (bloqueada) throw new ErroApi('muitas_tentativas', bloqueada.regra.mensagem, { esperarSegundos: bloqueada.segundos });

    let entrada;
    try {
      entrada = await deps.auth.entrar(email, codigo);
    } catch (erro) {
      // Só o código errado conta; falha do Auth, da rede ou do próprio limite do Auth não. Conta nos três limites.
      if (erro instanceof ErroApi && erro.codigo === 'codigo_invalido') {
        const novas = await Promise.all(
          regras.map(async (regra) => ({ regra, segundos: await deps.banco.registrarFalha(regra.chave, deps.agora(), regra.limite) })),
        );
        const nova = maiorEspera(novas);
        if (nova) {
          deps.log('aviso', 'login_bloqueado');
          throw new ErroApi('muitas_tentativas', nova.regra.mensagem, { esperarSegundos: nova.segundos });
        }
      }
      throw erro;
    }
    // Acertar zera só o par e-mail + IP: o teto por IP soma outros e-mails e não deve sumir porque um deles acertou.
    await deps.banco.limparFalhas(regras[0]!.chave);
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
