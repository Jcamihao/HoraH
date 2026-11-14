# Contrato: tela de conversas (o dono conversa com o cliente pelo app)

Objetivo: o dono abre uma tela no painel, vê as conversas de WhatsApp do salão, lê o histórico de um cliente e responde por ali, sem pegar o celular. Decisão do dono (2026-11-14): o bot só responde se o dono NÃO tiver falado com aquele cliente nas últimas 4 horas ("atendimento humano ativo"). Primeira fase: só texto.

## Modelo de dados

Sem tabela nova. Conversa = mensagens de `mensagens_log` agrupadas por `telefone` (forma canônica 55 + DDD + número) dentro do salão (tenant).

Única mudança de schema: novo valor `MANUAL` no enum `TipoMensagem` (mensagem escrita pelo dono na tela). Migration nova em `apps/api/prisma/migrations/<timestamp>_conversas/migration.sql` com `ALTER TYPE "TipoMensagem" ADD VALUE 'MANUAL';` e atualizar `schema.prisma`. O tipo da função `WhatsappService.enfileirar` (`tipo`) passa a aceitar `'MANUAL'`.

## Tipos compartilhados (`packages/shared/src/tipos.ts`)

```ts
export interface ConversaResumoDto {
  telefone: string;          // canônico, ex. "5511999998888"
  nome: string | null;       // nome do cliente se o telefone bater com um cliente do salão
  ultimaMensagem: string;    // texto, cortado em 120 caracteres
  ultimaEm: string;          // ISO
  ultimaDirecao: 'ENVIADA' | 'RECEBIDA';
  humanoAtivo: boolean;      // o dono falou com ele nas últimas 4 h (o bot está calado)
}
export interface MensagemChatDto {
  id: string;
  direcao: 'ENVIADA' | 'RECEBIDA';
  tipo: 'CONFIRMACAO' | 'LEMBRETE' | 'CANCELAMENTO_AUTOMATICO' | 'BOT' | 'MANUAL';
  texto: string;
  status: 'NA_FILA' | 'ENVIADA' | 'ENTREGUE' | 'LIDA' | 'FALHOU';
  em: string;                // ISO: enviadaEm ?? createdAt
  erro: string | null;
}
```

## Rotas (todas só para o DONO: `@Papeis(Papel.DONO)`, sem `@PermiteRestrito()`)

1. `GET /api/conversas` -> `ConversaResumoDto[]`, mais recente primeiro, no máximo 100.
2. `GET /api/conversas/:telefone?antes=<ISO>&limite=<1..100, padrão 50>` -> `MensagemChatDto[]` em ordem CRESCENTE de `em`. As mensagens mais recentes até `limite`; `antes` pagina para trás. `:telefone` passa por `normalizarWhatsapp` de `@hora-h/shared`; inválido = 400 "Telefone inválido.".
3. `POST /api/conversas/:telefone/mensagens` com corpo `{ "texto": string }` (1 a 2000 caracteres, sem espaços só) -> `MensagemChatDto` da mensagem criada.
   - Enfileira com `WhatsappService.enfileirar`, `tipo: 'MANUAL'`, `despacharJa: true`, `chave` única `manual:${telefone}:${Date.now()}:${random}`.
   - Sem WhatsApp conectado (sem `ConexaoWhatsapp` ou status != CONECTADA) = 409 "O WhatsApp do salão não está conectado.".
   - `enfileirar` devolveu false = 409 com a mesma mensagem.
   - Limite: no máximo 1 mensagem por 2 segundos por salão; acima disso 429 "Devagar: espere um instante para enviar de novo." (anti-duplo toque).

Erros no formato padrão do Nest, `message` em português.

## Regra do bot (atendimento humano ativo)

Em `WhatsappWebhookController.mensagemRecebida` (arquivo `apps/api/src/whatsapp/whatsapp.webhook.controller.ts`), DEPOIS de gravar a mensagem recebida e ANTES de `this.bot.receber`: se existir mensagem `direcao: 'ENVIADA'`, `tipo: 'MANUAL'`, mesmo `telefone`, `createdAt >= agora - 4 h`, não chama o bot (a mensagem fica registrada e visível na tela). Constante `HUMANO_ATIVO_MS = 4 * 3_600_000` exportada de um único lugar e usada também em `humanoAtivo` do resumo.

Lembrete, confirmação e cancelamento automático continuam saindo normalmente (não são o bot).

## Backend: onde mexer (só `apps/api` e `packages/shared`)

- `apps/api/src/conversas/` (módulo novo: `conversas.module.ts`, `conversas.controller.ts`, `conversas.service.ts`, `dto.ts`), registrado em `app.module.ts`. Importa o módulo que exporta `WhatsappService` (veja `WhatsappNucleoModule` e `whatsapp.module.ts`); sem import circular.
- Agrupar por telefone: uma consulta (ex. `findMany` com `distinct: ['telefone']`, `orderBy: createdAt desc`, ou SQL cru via Prisma já usado no projeto) e juntar o nome com `cliente.whatsapp`. Sem N+1.
- Testes e2e em `apps/api/test/conversas.e2e-spec.ts` (padrão de `whatsapp-lembretes.e2e-spec.ts` e `helpers.ts`): listar, histórico com paginação, enviar, 409 sem WhatsApp, 400 telefone inválido, 403 para profissional, isolamento entre salões, e que o bot NÃO responde depois de uma mensagem MANUAL e responde de novo depois de 4 h (usar parâmetro de tempo injetável ou ajustar `createdAt` no teste).

## Frontend: onde mexer (só `apps/web`)

- Feature nova `apps/web/src/app/features/conversas/` com `conversas.page.ts` (lista) e `conversa.page.ts` (chat), standalone + Signals, no estilo das telas existentes (`apps/web/DESIGN.md`, `_tokens.scss`, classes `group`, `row`, `btn`, `banner` já usadas).
- Rotas em `apps/web/src/app/app.routes.ts` dentro de `painel`: `conversas` e `conversas/:telefone`, só para DONO (veja como `whatsapp` restringe o papel).
- Entrada na navegação do painel (barra lateral/abas, veja `features/shell`): item "Conversas".
- Lista: nome (ou telefone formatado), última mensagem, hora, selo "Você está atendendo" quando `humanoAtivo`.
- Chat: balões (recebida à esquerda, enviada à direita), selo discreto para mensagens automáticas (`tipo != 'MANUAL'`), status (enviada/entregue/lida/falhou), caixa de texto e botão Enviar (Enter envia, Shift+Enter quebra linha), rola para o fim ao abrir e quando chega mensagem nova. Polling a cada 5 s só enquanto a aba está visível; parar ao sair da tela.
- Aviso fixo no chat: "Enquanto você conversar aqui, o bot fica quieto por 4 horas para esse cliente."
- Estado vazio ("Nenhuma conversa ainda") e erro 409 mostrado como banner.
- Na `agendamento.page.ts`, o item "WhatsApp / Abrir conversa" (hoje link externo `wa.me`) passa a abrir a conversa DENTRO do app: `routerLink` para `/painel/conversas/:telefone` (telefone canônico, use `normalizarWhatsapp`). Para o PROFISSIONAL (sem acesso à tela de conversas) o item continua como está hoje (`wa.me`).
- **Visual que simula o WhatsApp** (pedido do dono, 2026-11-14): a tela de chat deve parecer o WhatsApp, usando o design system do projeto só onde não houver conflito. Cabeçalho com seta de voltar, avatar (inicial do nome em círculo) e nome/telefone; fundo da conversa em bege claro (modo escuro: verde-azulado escuro) com padrão discreto; balão recebido branco à esquerda, balão enviado verde claro (`#d9fdd3` no claro, `#005c4b` no escuro) à direita, com "rabinho"; hora pequena dentro do balão; marcas de status nas enviadas (✓ enviada, ✓✓ entregue, ✓✓ azul lida, relógio na fila, ⚠ falhou); separador de dia ("Hoje", "Ontem", data); barra de digitação fixa embaixo com campo arredondado e botão redondo verde de enviar; mobile primeiro (390 px) e funcionando no desktop (coluna central com largura máxima). Nada de logotipo nem nome "WhatsApp" copiado da marca: é uma tela do Hora H com a mesma linguagem visual. Respeitar modo escuro e acessibilidade (contraste, `aria-label` no botão enviar, foco no campo).
- Testes de componente no padrão de `npm run test:web`.

## Limites conhecidos (não resolver nesta fase)

- Só texto: o webhook de entrada ignora mídia e grupos (`mensagemRecebida`), então a conversa não mostra foto, áudio nem figurinha.
- Histórico só a partir da conexão do WA-AKG (a sincronização do histórico antigo está desligada de propósito).
- Sem contador de não lidas, sem notificação push.

## Regras para todos os subagentes

- NÃO fazer commit nem push (o dono não pediu). Deixar na árvore de trabalho e listar os arquivos tocados. Nunca reset nem checkout destrutivo.
- Não tocar em `apps/api/src/whatsapp/waakg.provider.ts` nem em `scripts/dev.mjs` (alterações locais de outra tarefa). Não subir servidores nem mexer no `.env`.
- Não mexer nos arquivos da feature "lembrete manual" além do mínimo estritamente necessário (`.superpowers/sdd/lembrete-manual/contrato.md` lista os dela).
- Ao terminar: build, lint e testes da sua parte, com números reais. Dúvida ou mudança de contrato: seção "Decisões" abaixo e aviso a quem é afetado.

## Decisões

- **backend (dev, 2026-11-14)**: constante `HUMANO_ATIVO_MS` e `inicioDoAtendimentoHumano(agora)` em `apps/api/src/whatsapp/humano-ativo.ts` (fonte única: webhook e resumo). Sem contrato alterado.
- **Histórico sem SQL cru**: `semtenant-allowlist.spec.ts` só permite SQL cru em `health`, então não criei arquivo novo com `$queryRaw`. Paginação por `em` (enviadaEm ?? createdAt) feita com duas consultas limitadas (com envio / sem envio) e junção em memória. Ordem exata, `antes` = `em` do mais antigo da página anterior.
- **Lista**: `distinct: ['telefone']` do Prisma, ordenada em memória por `em`, corta em 100. Sem SQL cru.
- **POST /mensagens** responde 201 (cria recurso). Chave `manual:<telefone>:<ms>:<uuid>`.
- **Anti-duplo toque (429)**: mapa em memória por salão (uma instância da API). Se a API subir em mais de uma instância, o limite vira por instância: aceitável nesta fase.
- **Bot**: `enfileirar` aceita `tipo: 'MANUAL'`. Regra do webhook fica em `mensagemRecebida`, depois de gravar a RECEBIDA e antes de `bot.receber`; também cala a resposta de lembrete (SIM/NÃO), que roda dentro do bot.
- **Front**: `ConversaResumoDto` e `MensagemChatDto` em `packages/shared/src/tipos.ts`, rotas e formatos exatamente como no contrato. Chamar `GET /api/conversas/:telefone?antes=<em do mais antigo>&limite=50`.
