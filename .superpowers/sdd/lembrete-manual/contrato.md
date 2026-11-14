# Contrato: botão "Enviar lembrete agora" (lembrete manual por WhatsApp)

Objetivo: na tela de um agendamento do painel, o dono (ou o profissional dono da agenda) toca num botão e o lembrete de WhatsApp daquele agendamento sai agora, sem esperar o lembrete automático de 24 h.

## Rota (única)

`POST /api/agenda/agendamentos/:id/lembrete`  (no front: `api.post('/agenda/agendamentos/${id}/lembrete', {})`)

- Papéis: DONO e PROFISSIONAL (o profissional só no próprio agendamento, como `GET /agenda/agendamentos/:id`: usar `escopoDoProfissional` + `AgendaService.obterAgendamento`; agendamento de outro vira 404).
- NÃO usar `@PermiteRestrito()`: salão com assinatura em modo restrito não envia.
- Corpo: vazio (`{}`).
- Resposta 200: `{ "enfileirado": true }` (tipo `LembreteManualDto` em `packages/shared/src/tipos.ts`, exportado do pacote).

## Erros (todos com `message` em português, no formato padrão do Nest)

| Situação | Status | message |
|---|---|---|
| Agendamento não existe / é de outro profissional | 404 | "Agendamento não encontrado." |
| Status diferente de AGENDADO | 409 | "Só dá para lembrar um agendamento que ainda está agendado." |
| Horário já começou (`inicio <= agora`) | 409 | "Esse horário já começou." |
| Salão sem WhatsApp conectado (sem `ConexaoWhatsapp` ou status != CONECTADA) | 409 | "O WhatsApp do salão não está conectado." |
| Já saiu um lembrete (manual ou automático) para este agendamento nos últimos 5 minutos | 429 | "Um lembrete acabou de ser enviado. Espere alguns minutos para enviar de novo." |

## Comportamento

1. Valida na ordem da tabela acima.
2. Enfileira com `WhatsappService.enfileirar` usando o mesmo texto do lembrete automático (`textos.lembrete`, via `dadosDaMensagem`), `tipo: 'LEMBRETE'`, `agendamentoId`, e `chave` ÚNICA por envio manual: `lembrete-manual:${id}:${inicio.getTime()}:${Date.now()}` (a chave do automático, `lembrete:${id}:${inicio.getTime()}`, impediria reenviar). `despacharJa: true` (o envio sai na hora, sem esperar o job).
3. `tipo: 'LEMBRETE'` é de propósito: a confirmação de entrega e as respostas "1" (confirma) e "2" (cancela) do cliente funcionam igual ao lembrete automático.
4. Se `lembreteEnviadoEm` do agendamento for null, grava `now` nele, para o job automático não mandar um segundo lembrete logo depois. Se já tiver valor, não mexe.
5. Se `enfileirar` devolver `false`, responder 409 "O WhatsApp do salão não está conectado.".
6. O limite de 5 minutos olha `mensagem_log` (`tipo: 'LEMBRETE'`, `direcao: 'ENVIADA'`, mesmo `agendamentoId`, `createdAt >= agora - 5 min`).

## Onde mexer (backend, só `apps/api` e `packages/shared`)

- Método novo `enviarManual(agendamentoId, profissionalId | null)` em `apps/api/src/whatsapp/lembretes.service.ts` (lá já existem as dependências de `WhatsappService` e `AgendaService`).
- Método auxiliar em `WhatsappService` só se precisar (ex.: expor `enfileirar` com `chave` custom; ele já aceita `chave`).
- A rota fica num controller do `WhatsappModule` com `@Controller('agenda/agendamentos')` e `@Papeis(Papel.DONO, Papel.PROFISSIONAL)`, para não criar import circular entre `AgendaModule` e `WhatsappModule`. Registrar em `whatsapp.module.ts`.
- Tipo `LembreteManualDto` em `packages/shared/src/tipos.ts`.
- Testes e2e novos em `apps/api/test/whatsapp-lembrete-manual.e2e-spec.ts` (padrão de `whatsapp-lembretes.e2e-spec.ts` e `helpers.ts`): sucesso, 404 de outro profissional, 409 cancelado, 409 já começou, 409 sem WhatsApp, 429 repetido em menos de 5 min, e que a chave manual não colide com a automática.

## Onde mexer (frontend, só `apps/web`)

- Arquivo: `apps/web/src/app/features/agenda/agendamento.page.ts`.
- Botão "Enviar lembrete agora" (ícone existente, ex. `copy` ou o de mensagem se houver) dentro do bloco `@if (a.status === 'AGENDADO')`, ao lado de "Copiar link do cliente", visível só quando `!jaComecou()`.
- Ao tocar: `trabalhando.set(true)`, POST da rota, sucesso mostra em `aviso` "Lembrete enviado pelo WhatsApp." e erro mostra em `erro` o `message` devolvido pela API (padrão que a página já usa).
- Texto de apoio abaixo do botão: "O lembrete sai na hora pelo WhatsApp do salão. Se o cliente não responder, o horário pode ser cancelado automaticamente, como no lembrete normal."
- Sem confirmação em dois toques (envio de lembrete não é destrutivo). O limite de 5 minutos no backend evita duplo toque.
- Teste do componente no padrão dos testes existentes de `apps/web` (`npm run test:web`).

## Regras para os dois

- NÃO fazer commit nem push (o dono ainda não pediu). Deixar as mudanças na árvore de trabalho e listar os arquivos tocados. Nunca reset nem checkout destrutivo.
- Não tocar em `apps/api/src/whatsapp/waakg.provider.ts` nem em `scripts/dev.mjs` (têm alterações locais de outra tarefa).
- Não subir servidores nem mexer no `.env`.
- Ao terminar: rodar build, lint e testes da sua parte e relatar os números.
- Dúvida ou mudança de contrato: escrever neste arquivo (seção "Decisões") e avisar quem é afetado.

## Decisões

(vazio)
