# Contrato: resposta ao lembrete durante atendimento humano

## Objetivo

Quando o dono estiver atendendo um cliente pela tela de conversas, o bot continua silencioso por quatro horas para mensagens comuns. A única exceção são as respostas numéricas `1` e `2`, desde que exista para o telefone um agendamento futuro, pendente e com lembrete enviado. Assim, confirmar ou cancelar pelo WhatsApp ainda interrompe o cancelamento automático. Sinônimos como `sim` e `não` continuam silenciosos durante o atendimento humano.

## Escopo técnico

- Alterar apenas o backend e testes: `apps/api/src/whatsapp/` e `apps/api/test/`.
- Em `WhatsappWebhookController.mensagemRecebida`, depois de persistir a entrada, consultar se há atendimento humano ativo.
- Se não houver atendimento humano ativo: manter `this.bot.receber(telefone, texto)` exatamente como está.
- Se houver atendimento humano ativo: chamar o bot somente se a mensagem for exatamente `1` ou `2` e puder ser uma resposta de lembrete pendente. A decisão não pode aceitar números ou textos de outros estados da conversa.
- Mensagens comuns, sinônimos (`sim`, `não`), `menu`, ou `1` / `2` sem lembrete pendente continuam apenas registradas, sem mensagem automática e sem mudar o estado da conversa do bot.
- Não alterar a janela de quatro horas, autenticação HMAC, deduplicação, nem o comportamento sem atendimento humano.

## Testes obrigatórios

No cenário de conversa humana ativa, demonstrar por e2e que:

1. texto comum não recebe resposta do bot;
2. `1` com lembrete pendente confirma o agendamento e envia confirmação;
3. `2` com lembrete pendente cancela o agendamento e envia confirmação;
4. `1` sem lembrete pendente continua silencioso;
5. `sim` ou `não` com lembrete pendente continua silencioso durante o atendimento humano.

Reexecutar os testes existentes de conversas, lembretes e bot afetados. Não criar migration, não tocar no frontend, `.env`, WA-AKG, `scripts/dev.mjs`, nem fazer commit/push.

## Decisão do dono

Em 14/11/2026, o dono aprovou esta exceção. Ela prevalece sobre a regra anterior de silêncio absoluto durante atendimento humano.
