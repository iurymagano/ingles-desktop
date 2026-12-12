// Validação do que o servidor devolve: o app não confia no formato, confere antes de usar.
import { z } from 'zod';
import type { Assinatura, Conta, RespostaPortal, Sessao, Uso } from '../../shared/api-servidor';

const Texto = (max: number) => z.string().min(1).max(max);
const Contador = z.number().int().nonnegative();
const Plano = z.enum(['gratis', 'pro', 'fluente']);
const PlanoPago = z.enum(['pro', 'fluente']);
const Ciclo = z.enum(['mensal', 'anual']);

export const EsquemaUso = z.object({
  hoje: Contador,
  limiteDia: Contador.nullable(),
  mes: Contador,
  limiteMes: Contador.nullable(),
  renovaEm: Texto(40),
}) satisfies z.ZodType<Uso>;

export const EsquemaAssinatura = z.object({
  plano: PlanoPago,
  ciclo: Ciclo,
  status: z.enum(['ativa', 'pendente', 'cancelada', 'atrasada']),
  ateEm: Texto(40).nullable(),
}) satisfies z.ZodType<Assinatura>;

export const EsquemaConta = z.object({
  email: Texto(320),
  plano: Plano,
  uso: EsquemaUso,
  assinatura: EsquemaAssinatura.nullable(),
  tutorAvancado: z.boolean(),
}) satisfies z.ZodType<Conta>;

export const EsquemaSessao = z.object({
  tokenAcesso: Texto(8000),
  tokenRenovacao: Texto(8000),
  expiraEm: Texto(40),
}) satisfies z.ZodType<Sessao>;

/** A sessão como fica no cofre: os tokens e o e-mail de quem entrou. */
export const EsquemaSessaoGuardada = EsquemaSessao.extend({ email: Texto(320) });

export const EsquemaRespostaCodigo = z.object({ enviado: z.literal(true) });
export const EsquemaRespostaEntrar = z.object({ sessao: EsquemaSessao, conta: EsquemaConta });
export const EsquemaRespostaRenovar = z.object({ sessao: EsquemaSessao });
export const EsquemaRespostaCheckout = z.object({ url: Texto(2000) });
export const EsquemaRespostaPortal = z.object({ url: Texto(2000) }) satisfies z.ZodType<RespostaPortal>;
export const EsquemaRespostaCancelar = z.object({ assinatura: EsquemaAssinatura });
export const EsquemaRespostaSair = z.object({}).passthrough();
export const EsquemaRespostaExcluir = z.object({ excluida: z.literal(true) });
/** A resposta do tutor é conferida depois, com os mesmos validadores do uso direto (validarResposta e afins). */
export const EsquemaRespostaTutor = z.object({ resposta: z.unknown(), uso: EsquemaUso });

export const EsquemaErroServidor = z.object({
  erro: z.object({
    codigo: z.string().max(60),
    mensagem: z.string().max(2000).optional(),
    limite: z.object({ plano: Plano, tipo: z.enum(['dia', 'mes']), uso: EsquemaUso }).optional(),
  }),
});
