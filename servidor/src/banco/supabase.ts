import type { SupabaseClient } from '@supabase/supabase-js';
import type { Ciclo, PlanoPago, StatusAssinatura } from '../app-compartilhado';
import type {
  Banco,
  LimiteFalhas,
  LimitesCodigo,
  LimitesDeUso,
  RegistroAssinatura,
  RegistroConta,
  TentativaCodigo,
  UsoRegistrado,
} from './interface';

interface LinhaConta {
  id: string;
  email: string;
  stripe_customer_id: string | null;
}
interface LinhaAssinatura {
  id: string;
  conta_id: string;
  plano: PlanoPago;
  ciclo: Ciclo;
  status: StatusAssinatura;
  ate_em: string | null;
  atrasada_desde: string | null;
  atualizada_em: string;
}

const COLUNAS_CONTA = 'id, email, stripe_customer_id';

const paraConta = (l: LinhaConta): RegistroConta => ({ id: l.id, email: l.email, clienteCobrancaId: l.stripe_customer_id });
const paraAssinatura = (l: LinhaAssinatura): RegistroAssinatura => ({
  id: l.id,
  contaId: l.conta_id,
  plano: l.plano,
  ciclo: l.ciclo,
  status: l.status,
  ateEm: l.ate_em,
  atrasadaDesde: l.atrasada_desde,
  atualizadaEm: l.atualizada_em,
});

/**
 * Banco real: Supabase (Postgres) com a chave service_role. Contagens e limites passam por funções
 * SQL atômicas (supabase/migrations). Os erros daqui levam só o contexto e o código do erro, nunca
 * a mensagem do banco (que pode trazer dados da linha).
 */
export class BancoSupabase implements Banco {
  constructor(private readonly db: SupabaseClient) {}

  private conferir<T>(resultado: { data: T; error: { code?: string } | null }, contexto: string): T {
    if (resultado.error) throw new Error(`banco: ${contexto} falhou (${resultado.error.code ?? 'sem código'})`);
    return resultado.data;
  }

  async garantirConta(id: string, email: string): Promise<RegistroConta> {
    const linha = this.conferir(
      await this.db.from('contas').upsert({ id, email }, { onConflict: 'id' }).select(COLUNAS_CONTA).single<LinhaConta>(),
      'garantir conta',
    );
    if (!linha) throw new Error('banco: garantir conta sem resposta');
    return paraConta(linha);
  }

  async buscarConta(id: string): Promise<RegistroConta | null> {
    const linha = this.conferir(
      await this.db.from('contas').select(COLUNAS_CONTA).eq('id', id).maybeSingle<LinhaConta>(),
      'buscar conta',
    );
    return linha ? paraConta(linha) : null;
  }

  async buscarContaPorCliente(clienteCobrancaId: string): Promise<RegistroConta | null> {
    const linha = this.conferir(
      await this.db.from('contas').select(COLUNAS_CONTA).eq('stripe_customer_id', clienteCobrancaId).maybeSingle<LinhaConta>(),
      'buscar conta por cliente',
    );
    return linha ? paraConta(linha) : null;
  }

  async definirClienteCobranca(contaId: string, clienteCobrancaId: string): Promise<void> {
    this.conferir(
      await this.db.from('contas').update({ stripe_customer_id: clienteCobrancaId }).eq('id', contaId),
      'definir cliente de cobrança',
    );
  }

  /** As assinaturas e os contadores saem junto (`on delete cascade`). Apagar o usuário no Auth já faz o mesmo; aqui garante. */
  async excluirConta(id: string): Promise<void> {
    this.conferir(await this.db.from('contas').delete().eq('id', id), 'excluir conta');
  }

  async listarAssinaturas(contaId: string): Promise<RegistroAssinatura[]> {
    const linhas = this.conferir(
      await this.db.from('assinaturas').select('*').eq('conta_id', contaId).returns<LinhaAssinatura[]>(),
      'listar assinaturas',
    );
    return (linhas ?? []).map(paraAssinatura);
  }

  async buscarAssinatura(id: string): Promise<RegistroAssinatura | null> {
    const linha = this.conferir(
      await this.db.from('assinaturas').select('*').eq('id', id).maybeSingle<LinhaAssinatura>(),
      'buscar assinatura',
    );
    return linha ? paraAssinatura(linha) : null;
  }

  async salvarAssinatura(a: RegistroAssinatura): Promise<void> {
    this.conferir(
      await this.db.from('assinaturas').upsert(
        {
          id: a.id,
          conta_id: a.contaId,
          plano: a.plano,
          ciclo: a.ciclo,
          status: a.status,
          ate_em: a.ateEm,
          atrasada_desde: a.atrasadaDesde,
          atualizada_em: a.atualizadaEm,
        },
        { onConflict: 'id' },
      ),
      'salvar assinatura',
    );
  }

  async registrarPedido(contaId: string, dia: string, limites: LimitesDeUso): Promise<UsoRegistrado> {
    const linhas = this.conferir(
      await this.db.rpc('registrar_pedido', {
        p_conta: contaId,
        p_dia: dia,
        p_limite_dia: limites.limiteDia,
        p_limite_mes: limites.limiteMes,
      }),
      'registrar pedido',
    ) as Array<{ permitido: boolean; bloqueio: 'dia' | 'mes' | null; hoje: number; mes: number }>;
    const r = linhas[0];
    if (!r) throw new Error('banco: registrar pedido sem resposta');
    return { permitido: r.permitido, bloqueio: r.bloqueio, hoje: r.hoje, mes: r.mes };
  }

  async devolverPedido(contaId: string, dia: string): Promise<void> {
    this.conferir(await this.db.rpc('devolver_pedido', { p_conta: contaId, p_dia: dia }), 'devolver pedido');
  }

  async lerUso(contaId: string, dia: string): Promise<{ hoje: number; mes: number }> {
    const linhas = this.conferir(await this.db.rpc('ler_uso', { p_conta: contaId, p_dia: dia }), 'ler uso') as Array<{
      hoje: number;
      mes: number;
    }>;
    return linhas[0] ?? { hoje: 0, mes: 0 };
  }

  async registrarTentativaCodigo(chaves: string[], agora: Date, limites: LimitesCodigo): Promise<TentativaCodigo> {
    const linhas = this.conferir(
      await this.db.rpc('registrar_codigo', {
        p_chaves: chaves,
        p_agora: agora.toISOString(),
        p_por_minuto: limites.porMinuto,
        p_por_hora: limites.porHora,
      }),
      'registrar tentativa de código',
    ) as Array<{ permitido: boolean; motivo: 'minuto' | 'hora' | null; espera: number }>;
    const r = linhas[0];
    if (!r) throw new Error('banco: registrar tentativa de código sem resposta');
    return { permitido: r.permitido, motivo: r.motivo, esperarSegundos: r.espera };
  }

  async esperaDoBloqueio(chave: string, agora: Date): Promise<number> {
    const espera = this.conferir(await this.db.rpc('espera_login', { p_chave: chave, p_agora: agora.toISOString() }), 'ler bloqueio de login');
    return typeof espera === 'number' ? espera : 0;
  }

  async registrarFalha(chave: string, agora: Date, limite: LimiteFalhas): Promise<number> {
    const bloqueio = this.conferir(
      await this.db.rpc('registrar_falha_login', {
        p_chave: chave,
        p_agora: agora.toISOString(),
        p_max: limite.maximo,
        p_janela_s: limite.janelaSegundos,
        p_bloqueio_s: limite.bloqueioSegundos,
      }),
      'registrar falha de login',
    );
    return typeof bloqueio === 'number' ? bloqueio : 0;
  }

  async limparFalhas(chave: string): Promise<void> {
    this.conferir(await this.db.rpc('limpar_falhas_login', { p_chave: chave }), 'limpar falhas de login');
  }

  async registrarEvento(id: string): Promise<boolean> {
    return this.conferir(await this.db.rpc('registrar_evento', { p_id: id }), 'registrar evento') === true;
  }

  async esquecerEvento(id: string): Promise<void> {
    this.conferir(await this.db.from('eventos_pagamento').delete().eq('id', id), 'esquecer evento');
  }
}
