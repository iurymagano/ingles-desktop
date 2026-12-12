import { describe, expect, it } from 'vitest';
import type { Assinatura, Uso } from '../../src/shared/api-servidor';
import {
  acoesDaAssinatura,
  cronometro,
  dataDiaMes,
  dataNumerica,
  descricaoDoPlano,
  dataPorExtenso,
  emailValido,
  linhaDoAnual,
  medida,
  notaDeAssinatura,
  notaDoMes,
  numero,
  percentual,
  precoPorCiclo,
  reais,
  renovacaoDoMes,
  ROTULO_ACAO_ASSINATURA,
  TEXTO_BLOCO_CHAVE_DICA,
  TEXTO_EXCLUIR_TEXTO,
  TEXTO_GRATIS_SEM_CARTAO,
  TEXTO_SEM_CONTA,
  rotuloAssinar,
  soDigitosDoCodigo,
  textoContador,
  textoDaAssinatura,
  textoDoCancelamento,
  textoDeCobranca,
  textoDoLimiteDeDia,
  textoDoLimiteDeMes,
  textoDoMedidor,
} from '../../src/shared/conta-textos';
import { LIMITE_DIA_GRATIS, PLANOS_PAGOS, economiaDoAnual, mensalidadeDoAnual, nomeDoPlano } from '../../src/shared/planos';

function uso(parcial: Partial<Uso> = {}): Uso {
  return { hoje: 0, limiteDia: 10, mes: 0, limiteMes: null, renovaEm: '2026-12-13T03:00:00.000Z', ...parcial };
}
/** "Hoje" fixo dos testes de texto: 12/12/2026, meio-dia em Brasília. */
const HOJE = new Date('2026-12-12T15:00:00.000Z');
function assinatura(parcial: Partial<Assinatura> = {}): Assinatura {
  return { plano: 'pro', ciclo: 'mensal', status: 'ativa', ateEm: '2027-01-05T15:00:00.000Z', ...parcial };
}

describe('números e dinheiro', () => {
  it('milhar com ponto', () => {
    expect(numero(1500)).toBe('1.500');
    expect(numero(10)).toBe('10');
  });
  it('reais com vírgula; inteiro sem centavos', () => {
    expect(reais(1990)).toBe('R$ 19,90');
    expect(reais(14900)).toBe('R$ 149');
    expect(reais(39900)).toBe('R$ 399');
    expect(reais(4990)).toBe('R$ 49,90');
  });
  it('preço por ciclo e frase de cobrança', () => {
    expect(precoPorCiclo(1990, 'mensal')).toEqual({ valor: 'R$ 19,90', unidade: '/mês' });
    expect(precoPorCiclo(39900, 'anual')).toEqual({ valor: 'R$ 399', unidade: '/ano' });
    expect(textoDeCobranca(1990, 'mensal')).toBe('Cobrança de R$ 19,90 por mês.');
    expect(textoDeCobranca(39900, 'anual')).toBe('Cobrança de R$ 399 por ano.');
  });
});

describe('planos: equivalência do anual (bate com o site e o desenho)', () => {
  it('Pro anual sai a R$ 12,42 por mês, 38% menos', () => {
    expect(reais(mensalidadeDoAnual('pro'))).toBe('R$ 12,42');
    expect(economiaDoAnual('pro')).toBe(38);
  });
  it('Fluente anual sai a R$ 33,25 por mês, 33% menos', () => {
    expect(reais(mensalidadeDoAnual('fluente'))).toBe('R$ 33,25');
    expect(economiaDoAnual('fluente')).toBe(33);
  });
  it('limites iguais aos do servidor (docs/api-servidor.md)', () => {
    expect(LIMITE_DIA_GRATIS).toBe(10);
    expect(PLANOS_PAGOS.pro.limiteMes).toBe(1500);
    expect(PLANOS_PAGOS.fluente.limiteMes).toBe(3000);
    expect(PLANOS_PAGOS.fluente.limiteAvancado).toBe(600);
    expect(nomeDoPlano('gratis')).toBe('Grátis');
  });
});

describe('datas no fuso de Brasília', () => {
  it('dd/mm/aaaa', () => {
    expect(dataNumerica('2027-01-05T15:00:00.000Z')).toBe('05/01/2027');
  });
  it('vira o dia pelo horário de Brasília, não pelo UTC', () => {
    // 02:00 UTC ainda é o dia anterior em Brasília (23:00).
    expect(dataNumerica('2027-01-06T02:00:00.000Z')).toBe('05/01/2027');
    expect(dataDiaMes('2027-01-06T02:00:00.000Z')).toBe('05/01');
    expect(dataDiaMes(null)).toBe('');
  });
  it('data vazia ou torta vira texto vazio', () => {
    expect(dataNumerica(null)).toBe('');
    expect(dataNumerica('não é data')).toBe('');
    expect(dataPorExtenso(undefined)).toBe('');
  });
  it('"1º de janeiro" e "5 de fevereiro"', () => {
    expect(dataPorExtenso('2027-01-01T03:00:00.000Z')).toBe('1º de janeiro');
    expect(dataPorExtenso('2027-02-05T12:00:00.000Z')).toBe('5 de fevereiro');
  });
  it('o mês renova no dia 1 do mês seguinte', () => {
    expect(renovacaoDoMes('2026-12-13T03:00:00.000Z')).toBe('1º de janeiro');
    expect(renovacaoDoMes('2026-11-02T03:00:00.000Z')).toBe('1º de dezembro');
  });
  it('último dia do mês: o contador de hoje acaba à 0h do dia 1, e o mês vira junto', () => {
    // Hoje é 31/12 em Brasília; amanhã (renovaEm) é 01/01 à 0h = 03:00 UTC.
    expect(renovacaoDoMes('2027-01-01T03:00:00.000Z')).toBe('1º de janeiro');
  });
});

describe('uso e medidor', () => {
  it('"7 de 10 pedidos" com o número separado para o negrito', () => {
    expect(medida(7, 10)).toEqual({ usados: '7', resto: ' de 10 pedidos', texto: '7 de 10 pedidos' });
    expect(medida(312, 1500).texto).toBe('312 de 1.500 pedidos');
  });
  it('texto falado do medidor', () => {
    expect(textoDoMedidor(7, 10, 'hoje')).toBe('7 de 10 pedidos usados hoje');
    expect(textoDoMedidor(412, 3000, 'neste mês')).toBe('412 de 3.000 pedidos usados neste mês');
  });
});

describe('contador do chat (só Grátis, só quando restam 3 ou menos)', () => {
  it('não aparece com mais de 3 restantes', () => {
    expect(textoContador('gratis', uso({ hoje: 6 }))).toBeNull();
    expect(textoContador('gratis', uso({ hoje: 0 }))).toBeNull();
  });
  it('plural, singular e zero', () => {
    expect(textoContador('gratis', uso({ hoje: 7 }))).toBe('Faltam 3 pedidos hoje');
    expect(textoContador('gratis', uso({ hoje: 8 }))).toBe('Faltam 2 pedidos hoje');
    expect(textoContador('gratis', uso({ hoje: 9 }))).toBe('Falta 1 pedido hoje');
    expect(textoContador('gratis', uso({ hoje: 10 }))).toBe('10 de 10 pedidos hoje');
    expect(textoContador('gratis', uso({ hoje: 14 }))).toBe('10 de 10 pedidos hoje');
  });
  it('plano pago ou sem limite diário nunca mostra', () => {
    expect(textoContador('pro', uso({ hoje: 9 }))).toBeNull();
    expect(textoContador('gratis', uso({ hoje: 9, limiteDia: null }))).toBeNull();
  });
  it('usa o limite que o servidor mandou, não um fixo', () => {
    expect(textoContador('gratis', uso({ hoje: 19, limiteDia: 20 }))).toBe('Falta 1 pedido hoje');
  });
});

describe('assinatura em Preferências', () => {
  it('sem assinatura', () => {
    expect(textoDaAssinatura(null, HOJE)).toEqual({ selo: null, texto: 'Sem assinatura.' });
  });
  it('ativa mostra a próxima cobrança', () => {
    expect(textoDaAssinatura(assinatura(), HOJE)).toEqual({ selo: { texto: 'Ativa', tom: 'ok' }, texto: 'Próxima cobrança em 05/01/2027.' });
  });
  it('pendente fala do plano e do ciclo', () => {
    const t = textoDaAssinatura(assinatura({ status: 'pendente', ciclo: 'anual' }), HOJE);
    expect(t.selo).toEqual({ texto: 'Pendente', tom: 'neutro' });
    expect(t.texto).toBe('Pro anual. Aguardando a confirmação da Stripe.');
  });
  it('atrasada diz até quando o plano segue (fim da carência) e manda atualizar o cartão, sem tratar a data como a da falha', () => {
    const t = textoDaAssinatura(assinatura({ status: 'atrasada', plano: 'fluente', ateEm: '2026-12-15T15:00:00.000Z' }), HOJE);
    expect(t.selo).toEqual({ texto: 'Atrasada', tom: 'err' });
    expect(t.texto).toBe('Pagamento não aprovado. Seu plano segue até 15/12; atualize o cartão.');
    expect(t.texto).not.toMatch(/cobrar em|2026/);
  });
  it('atrasada com a carência vencida diz que voltou para o Grátis, sem prometer o plano até uma data que já passou', () => {
    const t = textoDaAssinatura(assinatura({ status: 'atrasada', plano: 'fluente', ateEm: '2026-12-05T15:00:00.000Z' }), HOJE);
    expect(t.selo).toEqual({ texto: 'Atrasada', tom: 'err' });
    expect(t.texto).toBe('Pagamento não aprovado. O prazo acabou em 05/12 e você voltou para o Grátis; atualize o cartão para voltar ao Fluente.');
    expect(t.texto).not.toContain('segue até');
  });
  it('atrasada: o fim da carência vale como instante (no mesmo dia, antes da hora ainda segue; na hora ou depois, venceu)', () => {
    const fim = '2026-12-12T18:00:00.000Z';
    const antes = textoDaAssinatura(assinatura({ status: 'atrasada', ateEm: fim }), new Date('2026-12-12T17:59:59.000Z'));
    expect(antes.texto).toBe('Pagamento não aprovado. Seu plano segue até 12/12; atualize o cartão.');
    const depois = textoDaAssinatura(assinatura({ status: 'atrasada', ateEm: fim }), new Date('2026-12-12T18:00:00.000Z'));
    expect(depois.texto).toContain('você voltou para o Grátis');
  });
  it('atrasada com data ilegível não quebra nem diz que venceu', () => {
    const t = textoDaAssinatura(assinatura({ status: 'atrasada', ateEm: 'amanhã' }), HOJE);
    expect(t.texto).toBe('Pagamento não aprovado. Atualize o cartão para manter o Pro.');
  });
  it('só a atrasada e a cancelada olham a data de hoje: ativa e pendente seguem iguais mesmo com a data passada', () => {
    const passada = '2026-01-05T15:00:00.000Z';
    expect(textoDaAssinatura(assinatura({ status: 'ativa', ateEm: passada }), HOJE).texto).toBe('Próxima cobrança em 05/01/2026.');
    expect(textoDaAssinatura(assinatura({ status: 'pendente', ateEm: passada }), HOJE).texto).toBe('Pro mensal. Aguardando a confirmação da Stripe.');
  });
  it('cancelada com o período já vencido diz que o plano acabou e que a pessoa está no Grátis, sem prometer "continua"', () => {
    const t = textoDaAssinatura(assinatura({ status: 'cancelada', plano: 'fluente', ateEm: '2026-12-05T15:00:00.000Z' }), HOJE);
    expect(t.selo).toEqual({ texto: 'Cancelada', tom: 'neutro' });
    expect(t.texto).toBe('Seu Fluente acabou em 05/12/2026 e você está no Grátis.');
    expect(t.texto).not.toMatch(/continua|volta para o Grátis/);
  });
  it('cancelada: o fim do período vale como instante (antes da hora ainda continua; na hora ou depois, acabou)', () => {
    const fim = '2026-12-12T18:00:00.000Z';
    const antes = textoDaAssinatura(assinatura({ status: 'cancelada', ateEm: fim }), new Date('2026-12-12T17:59:59.000Z'));
    expect(antes.texto).toBe('Você continua no Pro até 12/12/2026. Depois disso, volta para o Grátis.');
    const depois = textoDaAssinatura(assinatura({ status: 'cancelada', ateEm: fim }), new Date('2026-12-12T18:00:00.000Z'));
    expect(depois.texto).toBe('Seu Pro acabou em 12/12/2026 e você está no Grátis.');
  });
  it('cancelada com data ilegível não quebra nem diz que acabou', () => {
    expect(textoDaAssinatura(assinatura({ status: 'cancelada', ateEm: 'amanhã' }), HOJE).texto).toContain('até o fim do período pago');
  });
  it('cancelada diz até quando continua', () => {
    const t = textoDaAssinatura(assinatura({ status: 'cancelada' }), HOJE);
    expect(t.selo).toEqual({ texto: 'Cancelada', tom: 'neutro' });
    expect(t.texto).toBe('Você continua no Pro até 05/01/2027. Depois disso, volta para o Grátis.');
  });
  it('sem data a frase não quebra', () => {
    expect(textoDaAssinatura(assinatura({ status: 'cancelada', ateEm: null }), HOJE).texto).toContain('até o fim do período pago');
    expect(textoDaAssinatura(assinatura({ status: 'atrasada', ateEm: null }), HOJE).texto).toBe('Pagamento não aprovado. Atualize o cartão para manter o Pro.');
  });
  it('botões por situação', () => {
    expect(acoesDaAssinatura(null)).toEqual([{ acao: 'assinar', principal: true }]);
    expect(acoesDaAssinatura('ativa').map((a) => a.acao)).toEqual(['gerenciar', 'cancelar']);
    expect(acoesDaAssinatura('pendente').map((a) => a.acao)).toEqual(['verificar']);
    expect(acoesDaAssinatura('atrasada')).toEqual([
      { acao: 'gerenciar', principal: true },
      { acao: 'cancelar', principal: false },
    ]);
    expect(acoesDaAssinatura('cancelada')).toEqual([
      { acao: 'assinar-de-novo', principal: true },
      { acao: 'gerenciar', principal: false },
    ]);
  });
});

describe('nota do uso mensal', () => {
  it('Pro: uso justo e a data de zerar', () => {
    expect(notaDoMes('pro', uso({ mes: 312, limiteMes: 1500 }))).toBe('Uso justo. O contador volta a zero em 1º de janeiro.');
  });
  it('Fluente com avançado sobrando', () => {
    expect(notaDoMes('fluente', uso({ mes: 412, limiteMes: 3000 }))).toBe(
      'Tutor avançado nos primeiros 600 pedidos do mês (risca na barra): ainda restam 188. Uso justo. O contador volta a zero em 1º de janeiro.',
    );
  });
  it('Fluente depois dos 600', () => {
    expect(notaDoMes('fluente', uso({ mes: 700, limiteMes: 3000 }))).toBe(
      'O tutor avançado deste mês acabou. O uso justo continua até 3.000. O contador volta a zero em 1º de janeiro.',
    );
  });
});

describe('cartões de limite', () => {
  it('dia', () => {
    expect(textoDoLimiteDeDia(uso({ hoje: 10 }))).toEqual({
      titulo: 'Acabaram seus 10 pedidos de hoje.',
      texto: 'Eles voltam amanhã, à 0h (horário de Brasília). Assinando um plano, você continua agora.',
    });
  });
  it('mês no Pro oferece gerenciar e cita o Fluente', () => {
    const t = textoDoLimiteDeMes('pro', uso({ mes: 1500, limiteMes: 1500 }));
    expect(t.titulo).toBe('Você usou os 1500 pedidos deste mês.');
    expect(t.texto).toBe(
      'O uso justo do Pro volta a zero em 1º de janeiro, à 0h (horário de Brasília). O Fluente tem 3000 por mês e tutor avançado: você muda de plano pela Stripe.',
    );
    expect(t.temGerenciar).toBe(true);
  });
  it('mês no Fluente é só a primeira frase e sem botão', () => {
    const t = textoDoLimiteDeMes('fluente', uso({ mes: 3000, limiteMes: 3000 }));
    expect(t.titulo).toBe('Você usou os 3000 pedidos deste mês.');
    expect(t.texto).toBe('O uso justo do Fluente volta a zero em 1º de janeiro, à 0h (horário de Brasília).');
    expect(t.temGerenciar).toBe(false);
  });
});

describe('entrar', () => {
  it('cronômetro', () => {
    expect(cronometro(60)).toBe('1:00');
    expect(cronometro(42)).toBe('0:42');
    expect(cronometro(0.2)).toBe('0:01');
    expect(cronometro(-3)).toBe('0:00');
  });
  it('e-mail', () => {
    expect(emailValido('ana@exemplo.com')).toBe(true);
    expect(emailValido('  ana@exemplo.com ')).toBe(true);
    expect(emailValido('ana@exemplo')).toBe(false);
    expect(emailValido('ana exemplo.com')).toBe(false);
    expect(emailValido('')).toBe(false);
  });
  it('código só com dígitos, até 6', () => {
    expect(soDigitosDoCodigo('123 456')).toBe('123456');
    expect(soDigitosDoCodigo('12-34-56-78')).toBe('123456');
    expect(soDigitosDoCodigo('abc1d2')).toBe('12');
  });
});

describe('percentual do medidor', () => {
  it('conta a parte cheia e nunca passa de 100', () => {
    expect(percentual(0, 10)).toBe(0);
    expect(percentual(7, 10)).toBe(70);
    expect(percentual(312, 1500)).toBe(20.8);
    expect(percentual(1600, 1500)).toBe(100);
    expect(percentual(5, 0)).toBe(0);
    expect(percentual(-3, 10)).toBe(0);
  });
  it('a marca do Fluente cai em 20% da barra de 3000', () => {
    expect(percentual(600, 3000)).toBe(20);
  });
});

describe('escolha de plano', () => {
  const junto = (partes: Array<{ texto: string; forte: boolean }>) => partes.map((p) => (p.forte ? `**${p.texto}**` : p.texto)).join('');
  it('descreve cada plano com os números em negrito', () => {
    expect(junto(descricaoDoPlano('pro'))).toBe('Uso justo de **1500 pedidos** por mês.');
    expect(junto(descricaoDoPlano('fluente'))).toBe('Tutor avançado nos **primeiros 600** pedidos do mês. Uso justo de **3000**.');
  });
  it('linha do anual com a mensalidade equivalente e a economia', () => {
    expect(linhaDoAnual('pro')).toBe('Equivale a R$ 12,42 por mês, 38% menos que o mensal.');
    expect(linhaDoAnual('fluente')).toBe('Equivale a R$ 33,25 por mês, 33% menos que o mensal.');
  });
  it('botão e nota seguem o plano e o ciclo', () => {
    expect(rotuloAssinar('pro')).toBe('Assinar o Pro');
    expect(rotuloAssinar('fluente')).toBe('Assinar o Fluente');
    expect(notaDeAssinatura('pro', 'mensal')).toBe(
      'Cobrança de R$ 19,90 por mês. O pagamento abre no navegador, na Stripe. Você cancela quando quiser, em Preferências, e mantém o acesso até o fim do período pago.',
    );
    expect(notaDeAssinatura('fluente', 'anual')).toMatch(/^Cobrança de R\$ 399 por ano\. O pagamento abre/);
  });
});

describe('Preferências: textos do bloco Conta', () => {
  it('a confirmação de cancelar diz até quando vale o plano', () => {
    expect(textoDoCancelamento('pro', '2027-01-05T03:00:00.000Z')).toEqual({
      titulo: 'Cancelar a assinatura do Pro?',
      texto: 'Você mantém o acesso ao Pro até 05/01/2027. Depois disso, volta para o Grátis e a Stripe não cobra de novo.',
    });
    expect(textoDoCancelamento('fluente', null).texto).toMatch(/^Você mantém o acesso ao Fluente até o fim do período pago\./);
  });
  it('todo botão da assinatura tem rótulo', () => {
    const acoes = (['assinar', 'assinar-de-novo', 'gerenciar', 'cancelar', 'verificar'] as const).map((a) => ROTULO_ACAO_ASSINATURA[a]);
    expect(acoes).toEqual(['Assinar', 'Assinar de novo', 'Gerenciar assinatura', 'Cancelar assinatura', 'Verificar pagamento']);
  });
  it('sem conta, o convite repete o limite do Grátis', () => {
    expect(TEXTO_GRATIS_SEM_CARTAO).toBe('O plano Grátis dá 10 pedidos ao tutor por dia, sem cartão.');
    expect(TEXTO_SEM_CONTA).toBe('Entre para usar o tutor sem chave de API. O plano Grátis dá 10 pedidos ao tutor por dia, sem cartão.');
  });
  it('a exclusão avisa que não há reembolso e que não dá para desfazer', () => {
    expect(TEXTO_EXCLUIR_TEXTO).toMatch(/reembolso automático/);
    expect(TEXTO_EXCLUIR_TEXTO).toMatch(/desfazer/);
    expect(TEXTO_BLOCO_CHAVE_DICA).toMatch(/criptografada neste computador/);
  });
});
