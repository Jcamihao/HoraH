# Contrato: slug do salão no endereço do painel

Pedido do dono (2026-11-14): "vendo como dono, todas as rotas não contemplam o estabelecimento no slug". Formato escolhido pelo dono: `/<slug>/painel/agenda` (exemplo: `localhost:4200/salao-da-ana/painel/agenda`). Só frontend (`apps/web`). O backend NÃO muda: os e-mails continuam com `/painel/...` e o redirecionamento legado cuida disso.

## Regras

1. TODAS as telas do painel (hoje sob `/painel/...`) passam a ficar sob `/:slug/painel/...`. Mesmos filhos, mesmos nomes: `''` (início), `cadastro`, `cadastro/:etapa`, `agenda`, `agenda/novo`, `agenda/bloquear`, `agenda/:id`, `profissionais`, `profissionais/:id`, `servicos`, `configuracoes`, `assinatura`, `whatsapp`, `conversas`, `conversas/:telefone`, `notificacoes`, `meu-perfil`. A ordem das rotas filhas não muda (`agenda/novo` e `agenda/bloquear` antes de `agenda/:id`).
2. A rota pública `/:slug` (um segmento) e as rotas fixas (`entrar`, `cadastrar`, `convite/:token`, `agendamento/:token`) continuam como estão. `/:slug/painel` tem dois segmentos, então não colide com `/:slug`. Declare `:slug/painel` ANTES da rota pública `:slug` e da `**`.
3. O slug do endereço sempre é o slug REAL do salão logado (`EstabelecimentoStore.dados().slug`). Se o endereço trouxer outro slug (digitado, copiado de outro salão, ou o dono mudou o slug), o guard redireciona para o mesmo caminho com o slug certo, preservando o resto do caminho e a query string (`replaceUrl: true`). O slug na URL é só cosmético: a segurança continua no token e no tenant da API.
4. Links antigos `/painel` e `/painel/<qualquer coisa>` (e-mails já enviados, atalho do app instalado: `manifest.webmanifest` `start_url: "/painel"`, favoritos, a rota `''` que hoje redireciona para `painel`) continuam funcionando: um guard legado carrega o salão e redireciona para `/<slug>/painel/<resto>` preservando query. Sem login, `exigirLogin` manda para `/entrar?voltar=<url>` como hoje.
5. Não deixe nenhum `/painel/...` hardcoded em templates ou navegações (exceto o guard legado e os testes dele). Tudo passa pelo helper abaixo.

## Helper: `apps/web/src/app/core/painel-rotas.ts` (novo)

```ts
@Injectable({ providedIn: 'root' })
export class PainelRotas {
  /** Slug real do salão logado, ou null enquanto o salão não carregou. */
  readonly slug: Signal<string | null>;            // computed de EstabelecimentoStore.dados()?.slug
  /** Segmentos prontos para routerLink/navigate: ['/', slug, 'painel', ...partes]. Sem slug conhecido, cai em ['/painel', ...partes] (o guard legado resolve). */
  link(...partes: (string | number)[]): string[];
  /** Mesma coisa como string: '/slug/painel/agenda'. Para navbar `voltar` (aceita string | string[]) e navigateByUrl. */
  url(...partes: (string | number)[]): string;
}
```

Uso nas telas: `protected readonly rotas = inject(PainelRotas);` e no template `[routerLink]="rotas.link('agenda', a.id)"`, `[voltar]="rotas.url('agenda')"` no `hh-navbar` (veja os inputs do componente: `voltar` aceita string ou array), `this.router.navigate(rotas.link('agenda', criado.id))`.

## Guards (`apps/web/src/app/core/guards.ts`)

- `slugDoSalao` (novo, `CanActivateFn`, na rota `:slug/painel`, depois de `exigirLogin`): carrega o salão (`EstabelecimentoStore.carregar()`); se falhar, deixa passar (como `cadastroConcluido` faz). Se `route.params['slug'] !== dados.slug`, devolve `UrlTree` para a mesma URL trocando só o primeiro segmento (preserve resto do caminho, queryParams e fragment).
- `painelLegado` (novo): rota `painel` com filho `**` (e a própria `painel` sem filho): carrega o salão e devolve `UrlTree` `/<slug>/painel/<resto>`. A rota legada precisa de `exigirLogin` antes.
- Os guards existentes que hoje devolvem `/painel/agenda`, `/painel`, `/painel/cadastro` (`inicioPorPapel`, `soVisitante`, `soDono`, `cadastroConcluido`, `cadastroPendente`) passam a usar `PainelRotas` (já com slug) em vez de string fixa. `soVisitante` devolve `/painel` (legado resolve) ou usa o slug se já houver.
- `entrar.page.ts`, `cadastrar.page.ts` e `convite.page.ts` navegam para `/painel...`: depois do login o salão ainda não carregou, então `/painel` (legado) continua certo ali; mantenha, mas troque os que acontecem com o salão já carregado.

## Mudança de slug (Ajustes)

Em `configuracoes.page.ts`, depois de salvar um slug novo com sucesso: atualizar o store e navegar para `rotas.link('configuracoes')` com o slug novo, `replaceUrl: true`, para a barra de endereço não ficar com o slug velho (e o guard não precisar corrigir). O texto de ajuda "Seu link: horah.com.br/<slug>" não muda.

## Arquivos a tocar (lista de `grep -rn "/painel" apps/web/src`, 20 arquivos)

`app.routes.ts`, `core/guards.ts`, `core/painel-rotas.ts` (novo), `features/shell/shell.component.ts` (abas viram computed com `rotas.link`/`url`; `routerLinkActive` e `exato` seguem funcionando), `features/inicio`, `features/agenda/{agenda,agendamento,agendamento-novo,bloqueio}.page.ts`, `features/profissionais/{profissionais,profissional}.page.ts`, `features/configuracoes`, `features/assinatura`, `shared/assinatura-aviso.component.ts`, `features/whatsapp`, `features/conversas/{conversas,conversa}.page.ts`, `features/notificacoes`, `features/onboarding/cadastro.page.ts`, `features/auth/{entrar,cadastrar,convite}.page.ts`.

## Testes (padrão `npm run test:web`)

- `core/painel-rotas.spec.ts`: com slug → `['/', 'salao-da-ana', 'painel', 'agenda', 5]`; sem slug → `['/painel', ...]`; `url()` equivalente.
- `core/guards.spec.ts` (ou arquivo novo ao lado): `slugDoSalao` deixa passar com slug certo, redireciona preservando resto/query com slug errado, deixa passar se o salão não carregar; `painelLegado` redireciona `/painel` e `/painel/agenda?dia=2026-11-14` para o slug certo.
- Os specs existentes (`conversa.page.spec.ts`, `conversas.page.spec.ts`, `agendamento.page.spec.ts` e os demais) precisam continuar passando; se algum depender do caminho, ajuste ao novo formato.
- Teste de componente do shell (se não existir, um mínimo): o link "Agenda" aponta para `/<slug>/painel/agenda`.

## Regras para todos os subagentes

- NÃO fazer commit nem push. Nunca reset nem checkout destrutivo. Não subir servidores nem mexer no `.env`.
- Não mexer em `apps/api`, `packages/shared`, `scripts/dev.mjs`, `waakg.provider.ts`. Não mexer na rota pública `/:slug` nem nas telas de `features/publico`.
- Não mudar o visual das telas (só links e navegação), exceto o que este contrato pede.
- Ao terminar: `npm run build -w @hora-h/web`, `npm run test:web` (com `CHROME_BIN=/home/caminhao/.cache/puppeteer/chrome/linux-148.0.7778.97/chrome-linux64/chrome`; use o launcher `ChromeHeadlessCI`: `cd apps/web && npx ng test --watch=false --browsers=ChromeHeadlessCI`), `grep -rn "/painel" apps/web/src` (sobrar só o guard legado, `entrar/cadastrar/convite` quando justificado e testes) e relatar números reais.
- Dúvida ou mudança de contrato: seção "Decisões" abaixo.

## Decisões

- `link()` devolve `(string | number)[]` (não `string[]`): o contrato dá `5` como número no exemplo, e o número passa intacto.
- `entrar`, `cadastrar` e `convite` mantêm `/painel` literal (3 ocorrências): o salão ainda não carregou nesse ponto; o guard legado resolve.
- `slugDoSalao` e `painelLegado` devolvem `UrlTree` (como manda o contrato). `replaceUrl` não é configurável num UrlTree de guard; se o histórico ganhar entrada extra, a correção é trocar por `navigateByUrl(..., {replaceUrl: true})` + `return false`. Verificado no Chrome real: sem entrada extra no histórico (redirect inicial usa replace; `goBack` sai do app, não prende) e back dentro do app volta à tela anterior.
- Fallback de `painelLegado` quando a API falha (REVISÃO): antes a rota ficava sem componente (tela em branco). Agora o filho `**` da rota `painel` mostra `features/shell/painel-indisponivel.page.ts` ("Não deu para abrir o painel" + botão "Tentar de novo" que recarrega). Nunca vai para `/entrar`: `soVisitante` devolveria o logado para `/painel` e daria loop. Verificado no Chrome real (URL fica `/painel/agenda`, sem loop).
- Ajustes: após salvar slug diferente, `navigate(rotas.link('configuracoes'), {replaceUrl: true})`.
- Shell: `track aba.rotulo` (antes `track aba.caminho`, que muda de referência a cada recálculo).
- `public/manifest.webmanifest` (`start_url: "/painel"`) não foi tocado: fica fora de `apps/web/src` e o legado resolve.

## Revisão (sonnet, 2026-11-14)

- BUG CRÍTICO corrigido em `guards.ts`: `cadastroConcluido` e `cadastroPendente` chamavam `inject(PainelRotas)` DEPOIS do `await` (dentro do `try`). `inject()` fora do contexto lança, o `catch` engolia e devolvia `true`: o redirecionamento para `cadastro` (onboarding pendente) e para o início nunca acontecia. Agora `inject` de `EstabelecimentoStore` e `PainelRotas` ficam antes do `await`. Coberto por `app.routes.spec.ts` (mutante que desfaz isso morre).
- BUG corrigido: `EstabelecimentoStore` nunca era limpo ao trocar de usuário. Com o slug no endereço, quem saísse e entrasse com outro salão na mesma aba era levado para `/<slug do salão antigo>/painel` e via dados do salão antigo. `AuthStore.aplicar` descarta o salão em cache quando `estabelecimentoId` muda e `AuthStore.limpar` (sair, sessão vencida) também descarta. Testes em `auth.store.spec.ts`.
- Slug com maiúscula/espaço/`%20` no endereço: o guard compara estrito e redireciona para o slug real (verificado no Chrome real e em `guards.spec.ts`). Sem loop, porque depois do redirect o parâmetro é idêntico.
- `inicioPorPapel`/`soDono`/`soVisitante`/`cadastro*` devolvem URL com slug quando o salão já carregou (o guard `slugDoSalao` do pai sempre carrega antes) e `/painel/...` (legado) quando não; nunca loop.
- Tirado import `UrlTree` sem uso em `guards.ts`.
- Novo `app.routes.spec.ts`: rotas e guards reais (auth e salão falsos) cobrindo sem login, legado com query, slug errado, caminho desconhecido, profissional, onboarding pendente, API fora e `/entrar` logado.
