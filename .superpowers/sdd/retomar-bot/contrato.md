# Contrato: o dono reativa o bot manualmente numa conversa

Pedido do dono (2026-11-14): "quero que eu manualmente possa colocar o bot pra voltar a atender o usuário; quando mando mensagem pelo app o bot fica inativo por 4h, quero poder fazê-lo voltar".

## Regra de hoje (a que muda)

O bot fica calado para um cliente enquanto existir uma mensagem `MANUAL` enviada pelo dono nas últimas 4 h (`HUMANO_ATIVO_MS`, `apps/api/src/whatsapp/humano-ativo.ts`). A mesma consulta existe em DOIS lugares: `apps/api/src/whatsapp/whatsapp.webhook.controller.ts` (decide se o bot responde) e `apps/api/src/conversas/conversas.service.ts` (flag `humanoAtivo` da lista). Exceção que continua: `1` ou `2` respondendo a um lembrete pendente passa sempre.

## Nova regra

Atendimento humano ativo = existe mensagem `MANUAL` enviada com `createdAt >= agora - 4 h` e, se houver retomada, `createdAt > botRetomadoEm`. Ou seja, retomar o bot "apaga" as mensagens manuais anteriores do cálculo. A retomada vence um empate de milissegundos (precisão do banco), para que uma mensagem já presente no instante do clique não mantenha o bot pausado. Se o dono mandar uma NOVA mensagem manual depois de retomar, o silêncio de 4 h volta a valer (comportamento de hoje).

## Backend (`apps/api`)

1. Prisma + migration: campo `botRetomadoEm DateTime? @db.Timestamptz(3)` em `ConversaBot` (tabela `conversas_bot`).
2. Uma função só para a regra, em `humano-ativo.ts`: por exemplo `atendimentoHumanoAtivo(prisma, telefones, agora): Promise<Set<string>>`, usada pelo webhook (um telefone) e pelo resumo da lista (vários). Elimina a duplicação; nenhum dos dois pode manter a consulta própria.
3. Rotas novas em `conversas` (só dono, como as demais da tela):
   - `GET /conversas/:telefone/bot` -> `{ humanoAtivo: boolean; ateEm: string | null }` (`ateEm` = última manual + 4 h, ou null se não ativo).
   - `POST /conversas/:telefone/bot/retomar` -> mesma resposta já com `humanoAtivo: false`. Faz upsert de `ConversaBot` (cria com `estado: 'MENU'`, `dados: {}` se não existir), grava `botRetomadoEm = agora` e, se a conversa estava no meio de um fluxo, volta o estado para `MENU`. NÃO envia mensagem ao cliente: o bot volta a responder na próxima mensagem dele. Telefone inválido: 400 como as rotas vizinhas. Idempotente.
4. Tipos de resposta (`BotConversaDto`) em `packages/shared`.
5. Testes e2e em `apps/api/test/conversas.e2e-spec.ts` (já tem os de silêncio e de "1"/"2"): manual manda -> bot calado; retomar -> bot responde na mensagem seguinte; nova manual depois de retomar -> bot calado de novo; "1"/"2" continuam passando; `humanoAtivo` da lista vira false depois de retomar; salão B não retoma conversa do salão A; PROFISSIONAL leva 403.

## Frontend (`apps/web/src/app/features/conversas/`)

- `conversa.page.ts`: ao abrir, `GET /conversas/:telefone/bot` e repete junto da atualização das mensagens (já há intervalo de 5 s).
- Faixa de aviso (hoje fixa: "Enquanto você conversar aqui, o bot fica quieto por 4 horas para esse cliente."): quando `humanoAtivo`, mostra "Bot em pausa para este cliente até HH:mm" + botão "Reativar bot" (`.btn`, pequeno). Quando não ativo, mostra "Bot ligado para este cliente" sem botão. O botão chama `POST .../bot/retomar`, mostra "Reativando…" e depois atualiza a faixa; erro vira `.banner--bad`.
- Na lista (`conversas.page.ts`) o selo "Você está atendendo" some depois de retomar (vem do `humanoAtivo` do servidor, sem mudança de código se o contrato acima for cumprido).
- Sem hex nos componentes; tokens e tema escuro; usa `PainelRotas`. Testes Karma: faixa pausada mostra o botão, clique chama a rota e troca a faixa, erro mostra mensagem, sem pausa não mostra botão.

## Ordem

Roda DEPOIS da parte 1 do fluxo-bot (as duas mexem em `schema.prisma` e `migrations`; um agente por vez). Backend (haiku dev, sonnet revisor), depois frontend (haiku dev, sonnet revisor). Revisor sonnet obrigatório no backend: é regra de quando o bot fala com cliente. O agente principal confere os diffs, os testes e a integração real.

## Decisões

- Backend revisado em 14/11/2026: o POST de retomada usa HTTP 201, padrão do Nest, e o mesmo `BotConversaDto` do GET. O cliente deve aceitar a resposta normal de sucesso do `Api.post`.
- O cálculo compartilhado agrupa as mensagens por telefone no banco e compara apenas a última manual de cada cliente com `botRetomadoEm`.
- A retomada não cancela uma resposta automática que já estava em processamento; ela reinicia o estado persistido para as próximas mensagens. O teste de concorrência cobre retomadas simultâneas idempotentes e ausência de linhas duplicadas.
- Na tela, envio manual e retomada ficam bloqueados entre si enquanto uma dessas ações está em andamento. Isso evita duas ações locais concorrentes alterando a mesma pausa; o texto em edição é preservado. A faixa usa `role="status"` para anunciar a mudança ao leitor de tela.
- Uma consulta de estado iniciada antes do POST de retomada é invalidada e não pode restaurar a faixa antiga. O fim da pausa é exibido no fuso horário do salão, como os horários das mensagens.
