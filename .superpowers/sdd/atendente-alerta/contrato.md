# Contrato: pedido de atendente, aviso sonoro e contador de mensagens novas

Pedido do dono (2026-11-14): "uma opção de colocar pra atendimento humano, que aí reproduziria um áudio no PC ou no celular da loja, e toda vez que tiver mensagem nova aparecer uma pill com o número de mensagens novas" (a pílula vai no item "Conversas" do menu).

Decisões do dono nesta rodada:
- O som é configurável pelo dono: **desligado / só em pedido de atendente / em toda mensagem nova**.
- O aviso só precisa funcionar **com o painel aberto** (aba ou app, no PC ou no celular). Push com o app fechado fica fora desta fase.

Interpretação adotada (registrar no handoff; o dono pode corrigir):
- "Atendimento humano" = um **nó novo do fluxo do bot, `atendente`**, que o dono liga a uma opção do menu (ex.: "3) Falar com atendente"). Quando o cliente escolhe, o bot responde um texto, **fica calado para esse cliente** e o painel avisa (som + marca "Pediu atendente").
- A pílula conta **mensagens recebidas ainda não lidas**, de todas as conversas, independentemente de o bot ter respondido.

## 1. Modelo e regras (backend)

**Nó `atendente`** (em `packages/shared/src/fluxo-bot.ts`):
```ts
export interface NoAtendente extends NoBase { tipo: 'atendente'; texto: string }   // texto enviado ao cliente
```
- `TipoNo` ganha `'atendente'`; `NoFluxo` ganha `NoAtendente`; `TEXTO_ATENDENTE_PADRAO = 'Certo! Avisei a equipe. Em instantes alguém responde por aqui.'`.
- `validarFluxo`: no máximo **1** nó `atendente`; `texto` obrigatório, até 800 caracteres, mesmas variáveis permitidas; chaves permitidas `id,tipo,x,y,texto`; nó `atendente` não liga para nada (termina). Menus e mensagens podem apontar para ele.
- `FLUXO_PADRAO` **não muda** (regra de ouro: o padrão reproduz o bot de hoje). O dono adiciona o nó no editor.
- Os testes unitários de `validarFluxo` ganham os casos do nó novo (2 nós, texto vazio, campo extra, destino em mensagem para o atendente válido).

**Banco (migration nova, um subagente por vez; NUNCA aplicar no banco de dev: só `prisma migrate dev --create-only` num banco descartável ou escrever o SQL à mão e validar com `prisma validate`/`prisma format`; o `npm run dev` aplica depois):**
- `ConversaBot.atendenteSolicitadoEm DateTime? @db.Timestamptz(3)`.
- Tabela nova `ConversaLida` (`conversas_lidas`): `id uuid`, `estabelecimentoId uuid` (cascata), `telefone`, `lidaEm timestamptz`, `@@unique([estabelecimentoId, telefone])`. Entra em `CAMPO_TENANT` de `prisma.service.ts`. **Backfill na própria migration:** `INSERT ... SELECT DISTINCT estabelecimento_id, telefone, now() FROM <tabela de mensagens>` para que o histórico anterior não apareça como "não lido". Conferir o nome real das tabelas/colunas no `schema.prisma` (`MensagemLog`, direção `ENVIADA`/`RECEBIDA`).

**Regra única de silêncio (`apps/api/src/whatsapp/humano-ativo.ts`, função existente `atendimentosHumanosAtivos`):** o bot fica calado se existe, na janela de 4 h (`HUMANO_ATIVO_MS`) e **depois** de `botRetomadoEm`, uma mensagem `MANUAL` enviada **ou** um `atendenteSolicitadoEm`. Retomar o bot ("Reativar bot", já existe) apaga os dois. A exceção "1"/"2" com lembrete pendente continua igual. Nenhum outro lugar duplica a regra.

**Pedido de atendente pendente** = `atendenteSolicitadoEm` dentro de 4 h, depois de `botRetomadoEm`, **sem** mensagem `MANUAL` enviada depois dele. Quando o dono responde, deixa de estar "pendente" (o bot segue calado pelas 4 h normais).

**Motor (`bot.service.ts`):** ao chegar no nó `atendente`: envia o `texto` interpolado (somente variáveis validadas, texto puro), grava `atendenteSolicitadoEm = agora` (upsert de `ConversaBot`), deixa `estado: 'MENU'` e `dados: {}`. Mensagens seguintes do cliente ficam registradas e sem resposta (silêncio do webhook, regra acima). Fluxo inválido ou nó inexistente continua caindo no padrão.

**Rotas (só dono, `@Papeis(Papel.DONO)`; tenant sempre pelo `this.prisma.db`):**
| Rota | Resposta |
|---|---|
| `GET /conversas/nao-lidas` | `NaoLidasDto { total: number; atendentePendente: number; ultimaEntradaEm: string \| null; ultimoPedidoEm: string \| null }`. `total` = mensagens `RECEBIDA` com `createdAt >` `lidaEm` da conversa (sem `lidaEm` = todas, o backfill zera o histórico). `ultimaEntradaEm` e `ultimoPedidoEm` são cursores que só crescem: o front toca o som quando o cursor aumenta. Uma consulta agregada (sem N+1). **Throttle alto** (o front chama a cada 8 s por aba: `@Throttle({ default: { limit: 30, ttl: 60_000 } })` ou `@SkipThrottle`, conferir o padrão do app) e funciona em modo restrito (é GET). |
| `POST /conversas/:telefone/lida` | `204`. Upsert de `ConversaLida` com `lidaEm = agora`. Telefone inválido: 400 como as rotas vizinhas. Idempotente. Em modo restrito (assinatura vencida) o guard bloqueia POST: se for fácil isentar esta rota, isente (é só estado de leitura); se não for, registrar em "Decisões" e o front tolera a falha em silêncio. |
- `ConversaResumoDto` (lista `GET /conversas`) ganha `naoLidas: number` e `atendentePendente: boolean`. A lista deve calcular os dois em lote (um `groupBy`, sem N+1).
- Tipos de resposta em `packages/shared/src/tipos.ts` (`NaoLidasDto`).

**Testes e2e (`apps/api/test/`, arquivo novo `atendente.e2e-spec.ts` + ajustes em `conversas.e2e-spec.ts` se preciso):** fluxo publicado com menu → nó `atendente`: o cliente escolhe, recebe o texto, `atendenteSolicitadoEm` gravado, mensagem seguinte sem resposta; "1"/"2" com lembrete ainda passam; dono responde → `atendentePendente` false e bot ainda calado; "Reativar bot" → bot responde de novo; `nao-lidas` conta só `RECEBIDA` e só depois de `lidaEm`; `POST lida` zera a conversa; nova mensagem depois de ler volta a contar; **tenant:** salão B não vê nem marca conversa do salão A; PROFISSIONAL leva 403 nas duas rotas; telefone inválido 400; o backfill não deixa histórico antigo como não lido (teste de migration ou de função, o que o dev conseguir sem tocar o banco de dev). Suíte atual do bot e de conversas continua passando sem mudança.

## 2. Frontend

**A. Pílula, som e leitura (`apps/web`)**
- `core/nao-lidas.store.ts` (root): sinais `total`, `atendentePendente`, cursores; polling de `GET /conversas/nao-lidas` a cada 8 s **só para DONO com cadastro concluído**, parado quando deslogado; falha de rede não derruba a tela (mantém o último valor). Primeira resposta só inicializa os cursores (**nunca toca som no carregamento**).
- Pílula no item "Conversas" (menu lateral e barra de abas do celular, em `features/shell/shell.component.ts`): círculo/pílula com o `total`, "99+" acima de 99, escondida em zero; usa tokens (nada de hex), tema escuro, `aria-label` "Conversas, N mensagens novas". Prefixo `(N) ` no `document.title` quando `total > 0`.
- Lista de conversas (`conversas.page.ts`): pílula `naoLidas` por linha, selo "Pediu atendente" quando `atendentePendente`.
- Tela da conversa (`conversa.page.ts`): chama `POST /conversas/:telefone/lida` ao abrir e quando chegar mensagem nova com a aba visível; a pílula atualiza logo (otimista) e confirma no próximo ciclo. Sem alterar o que já existe (faixa "Reativar bot", polling de 5 s).
- Som: `core/alerta-som.service.ts`. **Sem arquivo de áudio:** tom curto de duas notas gerado com Web Audio (`AudioContext`, oscilador + envelope). Modos `desligado | pedido | todas`, guardados **por aparelho** em `localStorage` (try/catch; sem armazenamento = desligado). Toca quando `ultimoPedidoEm` aumenta (modos `pedido` e `todas`) ou `ultimaEntradaEm` aumenta (modo `todas`). Limite de um som por ciclo e pelo menos 3 s entre sons. O navegador bloqueia áudio antes de um toque: se `AudioContext.state === 'suspended'`, mostrar um aviso discreto na tela ("O som está ligado, mas o navegador precisa de um toque para liberar. Tocar aqui") que ao clique faz `resume()`. Timer de aba em segundo plano roda mais devagar (o navegador limita): documentar.
- Configuração: linha "Aviso sonoro" em Ajustes (`configuracoes.page.ts`), três opções (Desligado, Só quando pedir atendente, Em toda mensagem) como controle segmentado do app, mais botão "Testar som" (o toque também libera o áudio). Texto explica: "Vale para este aparelho; toca com o painel aberto."
- Testes Karma: store (primeira resposta não toca, cursor que sobe toca, modo desligado não toca, intervalo mínimo, parada ao deslogar), pílula (some em 0, 99+, aria-label), lista (selo e pílula), conversa (marca como lida ao abrir e com mensagem nova), configuração (persiste o modo, "Testar som"), aviso de áudio bloqueado.

**B. Editor de fluxo (`apps/web/src/app/features/bot/`)**
- `fluxo-editor.ts`: `adicionarNo` aceita `'atendente'` (no máximo 1; menus e mensagens podem apontar para ele); texto padrão `TEXTO_ATENDENTE_PADRAO`.
- Canvas, lista e painel: cartão próprio (ícone, destaque por token, **sem pontinho de saída**, selo "Pede atendente"); painel edita só o `texto` (com as variáveis). Barra "Adicionar" ganha "Atendente" (desligado se já existe, com o motivo).
- Simulador: ao chegar no nó, mostra o texto do nó e a linha "[atendente: o bot fica calado e a equipe é avisada]"; o simulador encerra a conversa de teste.
- `fluxo-simulador.ts`, `errosDoNo`, `resumoNo`, `ROTULO_TIPO_NO` e `fluxo-layout.ts` cobrem o tipo novo. Specs e mutantes como nas etapas anteriores.
- Esta parte **depende de coordenação com o redesenho das frases do bloco** (`fluxo-painel.component.ts`): rodar depois dele.

## 3. Ordem e divisão (um subagente por vez; haiku dev → sonnet revisor)

1. (já combinado, antes) Redesenho do painel de frases do bloco, em balões compactos.
2. **Backend** (shared + migration + motor + rotas + e2e). Revisor sonnet **obrigatório** (regra de quando o bot fala e silêncio com cliente, isolamento por salão), com mutantes (ex.: contar mensagem ENVIADA como não lida, ignorar `botRetomadoEm`, ignorar tenant em `nao-lidas`, pedido sem `texto` interpolado).
3. **Frontend A** (store, pílula, som, Ajustes, lista e conversa).
4. **Frontend B** (nó no editor).
5. Agente principal: build, testes, Chrome real (pílula nos dois temas, celular), integração real com a API, e o dono testa com WhatsApp real (cliente escolhe "Falar com atendente": o bot cala, o som toca, a pílula aparece; "Reativar bot" volta).

Regras para todos os subagentes: **nunca** rodar `prisma migrate deploy/dev/reset` nem `db push` contra o banco de desenvolvimento (porta 5440); `npm run dev` só o dono. Sem commit, push, reset, checkout destrutivo ou stash. Contrato e decisões neste arquivo. Relatórios em caveman, curtos.

## 4. Fora do escopo

Push com o app fechado (service worker, Web Push, FCM, notificação do sistema), escolha de arquivo de áudio, som diferente por cliente, horário de silêncio, atribuição de conversa a um profissional, contador por profissional, "marcar como não lida", notificação por e-mail do pedido de atendente.

## Decisões

(os subagentes registram aqui qualquer mudança de contrato)

### Backend (2026-11-14, dev haiku interrompido; revisão e correção sonnet)

O dev não entregou relatório. Resumo do que está implementado e das escolhas que ele fez sem registrar:

- **Nó `atendente`** (`packages/shared/src/fluxo-bot.ts`): `validarFluxo` exige `texto` (obrigatório, até 800, só variáveis conhecidas), recusa campo extra (inclusive `destino`), no máximo 1 nó. Menu e mensagem podem apontar para ele; `destinosDe` não devolve nada para ele. `FLUXO_PADRAO` inalterado (agora fixado por teste literal).
- **Motor** (`bot.service.ts`): o nó é tratado dentro do laço que segue a cadeia menu -> mensagem -> ..., então menu -> mensagem -> atendente também dispara (as mensagens do caminho saem antes, juntas, na mesma resposta). Interpolação só de `{salao}` (as demais variáveis viram vazio, como nas mensagens). A resposta carrega `pedidoAtendente: true` e o `upsert` de `ConversaBot` grava `atendenteSolicitadoEm = agora` sem mexer em `botRetomadoEm`; estado volta a `MENU`, `dados {}`.
- **Regra única de silêncio**: `humano-ativo.ts` ganhou `situacaoDoAtendimento(prisma, telefones, agora)` (substitui o antigo `atendimentosHumanosAtivos`; nada mais o usa). Webhook, lista (`GET /conversas`), `GET /conversas/:telefone/bot` e `GET /conversas/nao-lidas` chamam só ela. Duas consultas para N telefones. MANUAL e pedido contam se `>= agora - 4 h` e `> botRetomadoEm` (a retomada vence empate de ms). `pedidoPendente` = pedido válido sem MANUAL estritamente depois dele; `ateEm` = mais recente dos dois + 4 h.
- **Rotas** (`conversas.controller.ts`): `GET /conversas/nao-lidas` fica antes de `:telefone`; throttle 240/min (o padrão do app é 120/min; o contrato sugeria 30, mas 8 s por aba com várias abas/aparelhos do mesmo salão passaria de 30). `POST /conversas/:telefone/lida` tem `@PermiteRestrito()` (decisão do dev: é só estado de leitura; o GET já era permitido); coberto por teste de modo restrito. Papel: DONO pelo decorador da classe (o `RolesGuard` já nega por padrão sem `@Papeis`, então o decorador é redundante, mas explícito).
- **Contador**: `nao-lidas` e a lista usam um `$queryRaw` agregado (`COUNT(*) FILTER (...) ... GROUP BY telefone`) com `estabelecimentoId` explícito no SQL (o cliente escopado não cobre SQL cru) e `LEFT JOIN conversas_lidas`. `ultimaEntradaEm` = maior `createdAt` RECEBIDA do salão; `ultimoPedidoEm` = maior `atendenteSolicitadoEm` do salão sem janela de 4 h (cursor só cresce). `atendentePendente` em `nao-lidas` é a QUANTIDADE de conversas com pedido pendente (número, não booleano).
- **`POST lida`**: `upsert` com `lidaEm = agora` (servidor). Corrida de vários POST simultâneos para conversa nova testada (12 em paralelo: todos 204, uma linha).
- **Migration** `20261114200000_atendente_nao_lidas`: coluna + tabela `conversas_lidas` (FK com cascata, unique por salão+telefone) + backfill `INSERT ... SELECT DISTINCT ... FROM mensagens_log ... ON CONFLICT DO NOTHING` com `gen_random_uuid()` (nativo no PostgreSQL 13+; o embutido é o 17). NÃO aplicada no banco de dev; validada com `prisma validate` e pelos e2e (que rodam as migrations num Postgres descartável; o teste de backfill roda o mesmo SQL).

Escolhas do revisor:
- Teste instável de `conversas.e2e-spec.ts` ("retoma sem enviar..."): causa = o envio da mensagem manual é `void despachar()` (assíncrono), e o teste afirmava `envioPara(tel).toHaveLength(1)` logo depois do webhook, sem esperar o envio chegar ao fake. Reproduzido de forma determinística injetando 150 ms de atraso em `despachar`. Corrigido com `esperar` (mesmo conserto num teste novo de `atendente.e2e-spec.ts` que limpava `fake.envios` cedo demais).
- Empate manual == pedido (mesmo milissegundo): conta como NÃO pendente (`manual < pedido` é falso). Na prática não acontece; fica registrado.
