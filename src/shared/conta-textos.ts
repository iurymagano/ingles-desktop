// Textos e contas das telas de conta, sem DOM: o que a pessoa lê sobre plano, uso e assinatura.
// Tudo em pt-BR, no fuso de Brasília (o dia do servidor também vira à 0h lá).
import type { Assinatura, Ciclo, Plano, PlanoPago, StatusAssinatura, Uso } from './api-servidor';
import { LIMITE_DIA_GRATIS, PLANOS_PAGOS, economiaDoAnual, mensalidadeDoAnual, nomeDoPlano, precoDoPlano } from './planos';

export const FUSO = 'America/Sao_Paulo';

/** Quantos pedidos restantes ainda mostram o contador no chat (só plano Grátis). */
export const CONTADOR_ATE = 3;

/** 1500 vira "1.500". */
export function numero(n: number): string {
  return new Intl.NumberFormat('pt-BR').format(n);
}

/** 1990 vira "R$ 19,90"; 14900 vira "R$ 149". Espaço comum entre o símbolo e o número. */
export function reais(centavos: number): string {
  const inteiro = centavos % 100 === 0;
  const valor = (centavos / 100).toLocaleString('pt-BR', {
    minimumFractionDigits: inteiro ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return `R$ ${valor}`;
}

function partes(iso: string): { dia: number; mes: number; ano: number } | null {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const f = new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO, day: 'numeric', month: 'numeric', year: 'numeric' }).formatToParts(d);
  const pega = (tipo: string) => Number(f.find((p) => p.type === tipo)?.value);
  return { dia: pega('day'), mes: pega('month'), ano: pega('year') };
}

/** "05/01/2027" (dia, mês, ano de Brasília). Vazio se a data não existe. */
export function dataNumerica(iso: string | null | undefined): string {
  if (!iso) return '';
  const p = partes(iso);
  if (!p) return '';
  return `${String(p.dia).padStart(2, '0')}/${String(p.mes).padStart(2, '0')}/${p.ano}`;
}

/** "05/01" (dia e mês de Brasília). Vazio se a data não existe. */
export function dataDiaMes(iso: string | null | undefined): string {
  if (!iso) return '';
  const p = partes(iso);
  if (!p) return '';
  return `${String(p.dia).padStart(2, '0')}/${String(p.mes).padStart(2, '0')}`;
}

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

/** "1º de janeiro", "5 de fevereiro". Vazio se a data não existe. */
export function dataPorExtenso(iso: string | null | undefined): string {
  if (!iso) return '';
  const p = partes(iso);
  if (!p) return '';
  return `${p.dia === 1 ? '1º' : p.dia} de ${MESES[p.mes - 1] ?? ''}`;
}

/** Primeiro dia do mês seguinte, em "1º de janeiro", a partir da data (ISO) em que o contador do dia volta a zero. */
export function renovacaoDoMes(renovaEmIso: string): string {
  const inicio = new Date(renovaEmIso).getTime();
  // O dia de hoje termina 1 ms antes de `renovaEm`: se amanhã é dia 1, o mês de hoje é o que acaba.
  const p = Number.isNaN(inicio) ? null : partes(new Date(inicio - 1).toISOString());
  if (!p) return '1º do mês que vem';
  const proximo = p.mes === 12 ? 1 : p.mes + 1;
  return `1º de ${MESES[proximo - 1] ?? ''}`;
}

export function pedidos(n: number): string {
  return n === 1 ? '1 pedido' : `${numero(n)} pedidos`;
}

/** "7 de 10 pedidos" e o mesmo com o número em destaque: o chamador põe o negrito no `usados`. */
export function medida(usados: number, limite: number): { usados: string; resto: string; texto: string } {
  const u = numero(usados);
  const resto = ` de ${numero(limite)} pedidos`;
  return { usados: u, resto, texto: `${u}${resto}` };
}

/** Quanto da barra está cheia (0 a 100, duas casas), sem passar de 100 mesmo se o uso estourou o limite. */
export function percentual(usados: number, limite: number): number {
  if (limite <= 0) return 0;
  const p = (Math.max(0, usados) / limite) * 100;
  return Math.round(Math.min(100, p) * 100) / 100;
}

/** Texto falado do medidor: "7 de 10 pedidos usados hoje". */
export function textoDoMedidor(usados: number, limite: number, periodo: 'hoje' | 'neste mês'): string {
  return `${numero(usados)} de ${numero(limite)} pedidos usados ${periodo}`;
}

/** Contador sob a caixa de texto: só no Grátis e só quando restam poucos. null = não mostra. */
export function textoContador(plano: Plano, uso: Uso): string | null {
  if (plano !== 'gratis' || uso.limiteDia === null) return null;
  const restam = Math.max(0, uso.limiteDia - uso.hoje);
  if (restam > CONTADOR_ATE) return null;
  if (restam === 0) return `${numero(uso.limiteDia)} de ${numero(uso.limiteDia)} pedidos hoje`;
  return restam === 1 ? 'Falta 1 pedido hoje' : `Faltam ${restam} pedidos hoje`;
}

export function cicloPorExtenso(c: Ciclo): string {
  return c === 'mensal' ? 'mensal' : 'anual';
}

/** "Pro mensal." para a linha do plano. */
export function planoDaAssinatura(a: Pick<Assinatura, 'plano' | 'ciclo'>): string {
  return `${nomeDoPlano(a.plano)} ${cicloPorExtenso(a.ciclo)}`;
}

export interface TextoAssinatura {
  selo: { texto: string; tom: 'ok' | 'err' | 'neutro' } | null;
  texto: string;
}

/** true se `ateEm` (fim da carência ou do período pago, um instante) já passou. Data ilegível: não passou. */
function jaPassou(ateEm: string | null, hoje: Date): boolean {
  const fim = ateEm ? Date.parse(ateEm) : NaN;
  return Number.isFinite(fim) && fim <= hoje.getTime();
}

/**
 * Selo e frase da linha "Assinatura" de Preferências, por situação. `hoje` decide se a carência de uma conta atrasada
 * ou o período pago de uma assinatura cancelada já acabou: o servidor devolve a conta ao Grátis nesse dia, então o texto
 * deixa de dizer que o plano segue.
 */
export function textoDaAssinatura(a: Assinatura | null, hoje: Date): TextoAssinatura {
  if (!a) return { selo: null, texto: 'Sem assinatura.' };
  const plano = nomeDoPlano(a.plano);
  const data = dataNumerica(a.ateEm);
  const carencia = dataDiaMes(a.ateEm);
  switch (a.status) {
    case 'ativa':
      return { selo: { texto: 'Ativa', tom: 'ok' }, texto: data ? `Próxima cobrança em ${data}.` : 'Assinatura ativa.' };
    case 'pendente':
      return { selo: { texto: 'Pendente', tom: 'neutro' }, texto: `${planoDaAssinatura(a)}. Aguardando a confirmação da Stripe.` };
    case 'atrasada':
      return {
        selo: { texto: 'Atrasada', tom: 'err' },
        // `ateEm` de uma conta atrasada é o fim da carência, não o dia da falha: o texto fala do prazo, não da cobrança.
        texto: !carencia
          ? `Pagamento não aprovado. Atualize o cartão para manter o ${plano}.`
          : jaPassou(a.ateEm, hoje)
            ? `Pagamento não aprovado. O prazo acabou em ${carencia} e você voltou para o Grátis; atualize o cartão para voltar ao ${plano}.`
            : `Pagamento não aprovado. Seu plano segue até ${carencia}; atualize o cartão.`,
      };
    case 'cancelada':
      return {
        selo: { texto: 'Cancelada', tom: 'neutro' },
        texto: !data
          ? `Você continua no ${plano} até o fim do período pago. Depois disso, volta para o Grátis.`
          : jaPassou(a.ateEm, hoje)
            ? `Seu ${plano} acabou em ${data} e você está no Grátis.`
            : `Você continua no ${plano} até ${data}. Depois disso, volta para o Grátis.`,
      };
  }
}

/** Botões da linha "Assinatura" de Preferências, por situação. */
export type AcaoAssinatura = 'assinar' | 'assinar-de-novo' | 'gerenciar' | 'cancelar' | 'verificar';

export function acoesDaAssinatura(status: StatusAssinatura | null): Array<{ acao: AcaoAssinatura; principal: boolean }> {
  switch (status) {
    case null:
      return [{ acao: 'assinar', principal: true }];
    case 'ativa':
      return [
        { acao: 'gerenciar', principal: false },
        { acao: 'cancelar', principal: false },
      ];
    case 'pendente':
      return [{ acao: 'verificar', principal: false }];
    case 'atrasada':
      return [
        { acao: 'gerenciar', principal: true },
        { acao: 'cancelar', principal: false },
      ];
    case 'cancelada':
      return [
        { acao: 'assinar-de-novo', principal: true },
        { acao: 'gerenciar', principal: false },
      ];
  }
}

/** Texto abaixo do medidor do plano pago. `avancado` = pedidos ainda atendidos pelo tutor avançado (Fluente), se houver. */
export function notaDoMes(plano: Plano, uso: Uso): string {
  const volta = `O contador volta a zero em ${renovacaoDoMes(uso.renovaEm)}.`;
  if (plano === 'fluente') {
    const total = PLANOS_PAGOS.fluente.limiteAvancado ?? 0;
    const restam = Math.max(0, total - uso.mes);
    const limite = uso.limiteMes ?? PLANOS_PAGOS.fluente.limiteMes;
    return restam > 0
      ? `Tutor avançado nos primeiros ${numero(total)} pedidos do mês (risca na barra): ainda restam ${numero(restam)}. Uso justo. ${volta}`
      : `O tutor avançado deste mês acabou. O uso justo continua até ${numero(limite)}. ${volta}`;
  }
  return `Uso justo. ${volta}`;
}

export function textoDoLimiteDeDia(uso: Uso): { titulo: string; texto: string } {
  const n = uso.limiteDia ?? LIMITE_DIA_GRATIS;
  return {
    titulo: `Acabaram seus ${numero(n)} pedidos de hoje.`,
    texto: 'Eles voltam amanhã, à 0h (horário de Brasília). Assinando um plano, você continua agora.',
  };
}

export function textoDoLimiteDeMes(plano: Plano, uso: Uso): { titulo: string; texto: string; temGerenciar: boolean } {
  // Neste cartão os números vão sem ponto de milhar, como no desenho ("1500", "3000"); a tela de uso usa "1.500".
  const n = uso.limiteMes ?? (plano === 'fluente' ? PLANOS_PAGOS.fluente.limiteMes : PLANOS_PAGOS.pro.limiteMes);
  const volta = `O uso justo do ${nomeDoPlano(plano)} volta a zero em ${renovacaoDoMes(uso.renovaEm)}, à 0h (horário de Brasília).`;
  const titulo = `Você usou os ${n} pedidos deste mês.`;
  if (plano === 'pro') {
    return {
      titulo,
      texto: `${volta} O Fluente tem ${PLANOS_PAGOS.fluente.limiteMes} por mês e tutor avançado: você muda de plano pela Stripe.`,
      temGerenciar: true,
    };
  }
  return { titulo, texto: volta, temGerenciar: false };
}

/** Contagem regressiva "0:42". */
export function cronometro(segundos: number): string {
  const s = Math.max(0, Math.ceil(segundos));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export function emailValido(texto: string): boolean {
  return EMAIL.test(texto.trim());
}

/** Só dígitos, no máximo 6 (colar "123 456" ou "123-456" funciona). */
export function soDigitosDoCodigo(texto: string): string {
  return texto.replace(/\D/g, '').slice(0, 6);
}

/** Preço da opção de plano: "R$ 19,90" + "/mês". */
export function precoPorCiclo(centavos: number, ciclo: Ciclo): { valor: string; unidade: string } {
  return { valor: reais(centavos), unidade: ciclo === 'mensal' ? '/mês' : '/ano' };
}

/** "Cobrança de R$ 19,90 por mês." */
export function textoDeCobranca(centavos: number, ciclo: Ciclo): string {
  return `Cobrança de ${reais(centavos)} por ${ciclo === 'mensal' ? 'mês' : 'ano'}.`;
}

/** Texto de um plano na lista de escolha, em pedaços: `forte` vai em negrito. */
export interface ParteDeTexto {
  texto: string;
  forte: boolean;
}

export function descricaoDoPlano(plano: PlanoPago): ParteDeTexto[] {
  const dados = PLANOS_PAGOS[plano];
  if (dados.limiteAvancado !== null) {
    return [
      { texto: 'Tutor avançado nos ', forte: false },
      { texto: `primeiros ${dados.limiteAvancado}`, forte: true },
      { texto: ' pedidos do mês. Uso justo de ', forte: false },
      { texto: String(dados.limiteMes), forte: true },
      { texto: '.', forte: false },
    ];
  }
  return [
    { texto: 'Uso justo de ', forte: false },
    { texto: `${dados.limiteMes} pedidos`, forte: true },
    { texto: ' por mês.', forte: false },
  ];
}

/** "Equivale a R$ 12,42 por mês, 38% menos que o mensal." */
export function linhaDoAnual(plano: PlanoPago): string {
  return `Equivale a ${reais(mensalidadeDoAnual(plano))} por mês, ${economiaDoAnual(plano)}% menos que o mensal.`;
}

export function rotuloAssinar(plano: PlanoPago): string {
  return `Assinar o ${nomeDoPlano(plano)}`;
}

/** Nota sob o botão "Assinar o ...". */
export function notaDeAssinatura(plano: PlanoPago, ciclo: Ciclo): string {
  return `${textoDeCobranca(precoDoPlano(plano, ciclo), ciclo)} O pagamento abre no navegador, na Stripe. Você cancela quando quiser, em Preferências, e mantém o acesso até o fim do período pago.`;
}

export const TEXTO_STRIPE_ABRIU = 'A Stripe abriu no navegador. Volte aqui quando terminar o pagamento.';
export const TEXTO_STRIPE_FALHOU = 'Não deu para abrir a Stripe. Tente de novo.';

/** Frase sobre o plano Grátis, igual no chat ("precisa entrar") e nas Preferências. */
export const TEXTO_GRATIS_SEM_CARTAO = `O plano Grátis dá ${LIMITE_DIA_GRATIS} pedidos ao tutor por dia, sem cartão.`;

// ---------- Preferências: bloco Conta ----------

export const TEXTO_NAO_ENTROU = 'Você não entrou.';
export const TEXTO_SEM_CONTA = `Entre para usar o tutor sem chave de API. ${TEXTO_GRATIS_SEM_CARTAO}`;
export const TEXTO_SO_CHAVE = 'Você usa a sua chave da Anthropic.';
export const TEXTO_SO_CHAVE_DICA = 'O tutor não tem limite do app. Entre se quiser usar o tutor do app, sem chave.';
export const TEXTO_USANDO_CHAVE = 'Usando sua chave da Anthropic';
export const TEXTO_USANDO_CHAVE_DICA = 'O tutor fala direto com a Anthropic, e os pedidos não contam no limite do plano.';
export const TEXTO_BLOCO_CHAVE = 'Minha chave da Anthropic (avançado)';
export const TEXTO_BLOCO_CHAVE_DICA =
  'Com a sua chave o tutor fala direto com a Anthropic: sem conta e sem limite do app. O custo é seu. A chave fica criptografada neste computador.';
export const TEXTO_GERENCIAR_DICA = 'Gerenciar assinatura abre a Stripe no navegador: trocar cartão, ver faturas e mudar de plano.';
export const TEXTO_AINDA_PENDENTE = 'A Stripe ainda não confirmou. Tente de novo em instantes.';
export const TEXTO_CANCELAR_FALHOU = 'Não deu para cancelar. Tente de novo.';
export const TEXTO_EXCLUIR_FALHOU = 'Não deu para excluir a conta. Tente de novo.';
export const TEXTO_SEM_LEITURA = 'Não deu para ler os dados da conta agora.';

export const ROTULO_ACAO_ASSINATURA: Record<AcaoAssinatura, string> = {
  assinar: 'Assinar',
  'assinar-de-novo': 'Assinar de novo',
  gerenciar: 'Gerenciar assinatura',
  cancelar: 'Cancelar assinatura',
  verificar: 'Verificar pagamento',
};

/** Confirmação de "Cancelar assinatura": título em negrito e o resto da frase. */
export function textoDoCancelamento(plano: Plano, ateEm: string | null | undefined): { titulo: string; texto: string } {
  const nome = nomeDoPlano(plano);
  const data = dataNumerica(ateEm);
  const ate = data ? `até ${data}` : 'até o fim do período pago';
  return {
    titulo: `Cancelar a assinatura do ${nome}?`,
    texto: `Você mantém o acesso ao ${nome} ${ate}. Depois disso, volta para o Grátis e a Stripe não cobra de novo.`,
  };
}

/** Confirmação de "Excluir conta". */
export const TEXTO_EXCLUIR_TITULO = 'Excluir a sua conta?';
export const TEXTO_EXCLUIR_TEXTO =
  'Isso apaga o seu e-mail, o seu plano e o seu uso, e encerra a assinatura. Não há reembolso automático e não dá para desfazer.';
