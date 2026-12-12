import { api } from '../comum/api';

type Ouvinte = () => void;

/** As preferências que a tela do chat precisa saber, sempre iguais às do processo principal. */
class StorePrefs {
  /** Salvar automaticamente os trechos explicados (ligado por padrão). */
  palavrasAuto = true;
  private readonly ouvintes = new Set<Ouvinte>();

  aoMudar(cb: Ouvinte): void {
    this.ouvintes.add(cb);
  }

  async iniciar(): Promise<void> {
    api.config.aoMudar((c) => this.definir(c.palavrasAuto));
    this.definir((await api.config.obter()).palavrasAuto);
  }

  private definir(auto: boolean): void {
    if (auto === this.palavrasAuto) return;
    this.palavrasAuto = auto;
    for (const cb of this.ouvintes) cb();
  }
}

export const prefs = new StorePrefs();
