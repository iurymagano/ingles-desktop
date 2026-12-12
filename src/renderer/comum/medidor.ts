import { percentual, textoDoMedidor } from '../../shared/conta-textos';
import { h } from './dom';

interface OpcoesMedidor {
  usados: number;
  limite: number;
  periodo: 'hoje' | 'neste mês';
  /** Nome falado do medidor ("Pedidos usados hoje"). */
  rotulo: string;
}

function atributos({ usados, limite, periodo, rotulo }: OpcoesMedidor): Record<string, string | number> {
  return {
    role: 'meter',
    'aria-label': rotulo,
    'aria-valuemin': 0,
    'aria-valuemax': limite,
    'aria-valuenow': Math.min(Math.max(0, usados), limite),
    'aria-valuetext': textoDoMedidor(usados, limite, periodo),
  };
}

/** Um traço por pedido (plano Grátis, por dia). */
export function medidorDePedidos(o: OpcoesMedidor): HTMLElement {
  const tracos = Array.from({ length: o.limite }, (_, i) => h('i', { class: i < o.usados ? 'on' : null }));
  return h('div', { class: `medidor pips${o.usados >= o.limite ? ' cheio' : ''}`, ...atributos(o) }, ...tracos);
}

/** Barra contínua (planos pagos, por mês). `marca` põe um risco onde acaba o tutor avançado (Fluente). */
export function medidorDoMes(o: OpcoesMedidor & { marca?: number | null }): HTMLElement {
  const enche = h('span', { class: 'enche' });
  enche.style.width = `${percentual(o.usados, o.limite)}%`;
  let corte: HTMLElement | null = null;
  if (o.marca !== undefined && o.marca !== null && o.marca > 0 && o.marca < o.limite) {
    corte = h('span', { class: 'corte', 'aria-hidden': 'true' });
    corte.style.left = `${percentual(o.marca, o.limite)}%`;
  }
  return h('div', { class: `medidor barra${o.usados >= o.limite ? ' cheio' : ''}`, ...atributos(o) }, enche, corte);
}
