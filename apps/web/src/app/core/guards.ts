import { inject } from '@angular/core';
import { CanActivateFn, PRIMARY_OUTLET, Router } from '@angular/router';
import { Papel } from '@hora-h/shared';
import { AuthStore } from './auth.store';
import { EstabelecimentoStore } from './estabelecimento.store';
import { PainelRotas } from './painel-rotas';

export const exigirLogin: CanActivateFn = (_rota, estado) => {
  const auth = inject(AuthStore);
  const router = inject(Router);
  return auth.logado() ? true : router.createUrlTree(['/entrar'], { queryParams: { voltar: estado.url } });
};

/** Segmentos e query de um endereço, para refazer o caminho com outro slug. */
function partesDaUrl(router: Router, url: string) {
  const arvore = router.parseUrl(url);
  const segmentos = arvore.root.children[PRIMARY_OUTLET]?.segments.map((s) => s.path) ?? [];
  return { segmentos, queryParams: arvore.queryParams, fragment: arvore.fragment ?? undefined };
}

/** O profissional não tem tela de início: a casa dele é a própria agenda. */
export const inicioPorPapel: CanActivateFn = () => {
  const auth = inject(AuthStore);
  return auth.usuario()?.papel === Papel.PROFISSIONAL ? inject(Router).createUrlTree(inject(PainelRotas).link('agenda')) : true;
};

export const soVisitante: CanActivateFn = () => {
  const auth = inject(AuthStore);
  return auth.logado() ? inject(Router).createUrlTree(inject(PainelRotas).link()) : true;
};

export const soDono: CanActivateFn = () => {
  const auth = inject(AuthStore);
  return auth.usuario()?.papel === Papel.DONO ? true : inject(Router).createUrlTree(inject(PainelRotas).link());
};

/** O dono só usa o painel completo depois de terminar o passo a passo. */
export const cadastroConcluido: CanActivateFn = async () => {
  const auth = inject(AuthStore);
  const router = inject(Router);
  // inject() só funciona antes do primeiro await: depois dele lançaria, e o catch abaixo engoliria o erro.
  const salao = inject(EstabelecimentoStore);
  const rotas = inject(PainelRotas);
  if (auth.usuario()?.papel !== Papel.DONO) return true;
  try {
    const e = await salao.carregar();
    return e.onboardingConcluido ? true : router.createUrlTree(rotas.link('cadastro'));
  } catch {
    return true;
  }
};

export const cadastroPendente: CanActivateFn = async () => {
  const router = inject(Router);
  const salao = inject(EstabelecimentoStore);
  const rotas = inject(PainelRotas);
  try {
    const e = await salao.carregar();
    return e.onboardingConcluido ? router.createUrlTree(rotas.link()) : true;
  } catch {
    return true;
  }
};

/**
 * Na rota `:slug/painel`: se o slug do endereço não é o do salão logado (digitado, copiado, ou trocado
 * em Ajustes), refaz o mesmo caminho com o slug certo. Se o salão não carregar, deixa passar.
 */
export const slugDoSalao: CanActivateFn = async (rota, estado) => {
  const router = inject(Router);
  const store = inject(EstabelecimentoStore);
  let salao;
  try {
    salao = await store.carregar();
  } catch {
    return true;
  }
  if (rota.params['slug'] === salao.slug) return true;
  const { segmentos, queryParams, fragment } = partesDaUrl(router, estado.url);
  return router.createUrlTree(['/' + salao.slug, ...segmentos.slice(1)], { queryParams, fragment });
};

/**
 * Link antigo `/painel/...` (e-mails, app instalado, favoritos): leva para `/<slug>/painel/...` com o
 * slug do salão logado, preservando caminho e query. Se o salão não carregar, deixa passar e a rota mostra
 * a tela "não deu para abrir" (nunca `/entrar`: `soVisitante` devolveria para `/painel` e daria loop).
 */
export const painelLegado: CanActivateFn = async (_rota, estado) => {
  const router = inject(Router);
  const store = inject(EstabelecimentoStore);
  let salao;
  try {
    salao = await store.carregar();
  } catch {
    return true;
  }
  const { segmentos, queryParams, fragment } = partesDaUrl(router, estado.url);
  return router.createUrlTree(['/' + salao.slug, ...segmentos], { queryParams, fragment });
};
