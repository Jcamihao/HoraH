import { Injectable, Signal, computed, inject } from '@angular/core';
import { EstabelecimentoStore } from './estabelecimento.store';

/**
 * Monta os endereços do painel com o slug real do salão logado: `/<slug>/painel/<partes>`.
 * Sem slug conhecido (salão ainda não carregou), cai em `/painel/<partes>`: o guard legado resolve.
 */
@Injectable({ providedIn: 'root' })
export class PainelRotas {
  private readonly store = inject(EstabelecimentoStore);

  /** Slug real do salão logado, ou null enquanto o salão não carregou. */
  readonly slug: Signal<string | null> = computed(() => this.store.dados()?.slug ?? null);

  /** Segmentos prontos para routerLink/navigate: `['/', slug, 'painel', ...partes]`. */
  link(...partes: (string | number)[]): (string | number)[] {
    const slug = this.slug();
    return slug ? ['/', slug, 'painel', ...partes] : ['/painel', ...partes];
  }

  /** Mesmo endereço como string: `/slug/painel/agenda`. Para `voltar` da navbar e navigateByUrl. */
  url(...partes: (string | number)[]): string {
    const slug = this.slug();
    const caminho = partes.map((p) => `/${p}`).join('');
    return slug ? `/${slug}/painel${caminho}` : `/painel${caminho}`;
  }
}
