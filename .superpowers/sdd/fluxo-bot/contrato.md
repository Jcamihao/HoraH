# Contrato: editor visual de fluxo do assistente virtual (bot)

Pedido do dono (2026-11-14): "uma área de desenho de fluxo, queria muito poder mexer nos fluxos do chatbot". Escopo escolhido pelo dono: **blocos prontos + mensagens livres**. O dono desenha o menu do bot num canvas, edita todos os textos, cria opções novas no menu (resposta fixa, submenu) e remove ou liga etapas. A busca de horário, a reserva, o cancelamento e a remarcação continuam sendo os blocos prontos que usam as regras reais da agenda: não dá para montar um fluxo que quebre o agendamento.

Regra de ouro: **o fluxo padrão tem de reproduzir o comportamento de hoje, mensagem por mensagem.** Os testes atuais do bot (`apps/api/test/whatsapp-bot.e2e-spec.ts` e `conversas.e2e-spec.ts`) devem continuar passando sem mudança, rodando com o fluxo padrão.

## 1. Modelo do fluxo (`packages/shared`, novo arquivo `fluxo-bot.ts`)

```ts
export type TipoNo = 'menu' | 'mensagem' | 'agendar' | 'meus';

interface NoBase { id: string; x: number; y: number }          // x,y: posição no canvas (só visual)

export interface NoMenu extends NoBase {
  tipo: 'menu';
  texto: string;                                                // cabeçalho; o app acrescenta "1) …" por opção
  opcoes: { rotulo: string; destino: string }[];                // destino = id de outro nó; 1 a 9 opções
}
export interface NoMensagem extends NoBase {
  tipo: 'mensagem';
  texto: string;
  destino: string | null;                                       // null = termina e volta ao início do fluxo
}
export interface NoAgendar extends NoBase {
  tipo: 'agendar';
  textos: TextosAgendar;                                        // todos opcionais; ausente = texto padrão
}
export interface NoMeus extends NoBase {
  tipo: 'meus';
  textos: TextosMeus;
}
export interface Fluxo { versao: 1; inicio: string; nos: (NoMenu | NoMensagem | NoAgendar | NoMeus)[] }
```

- `inicio` aponta para um nó `menu` (o primeiro que o cliente vê).
- `TextosAgendar` e `TextosMeus` listam cada mensagem que o bloco usa (ver seção 4). Cada texto aceita as variáveis `{salao}`, `{nome}`, `{profissional}`, `{servico}`, `{quando}`, `{preco}`, quando fizerem sentido para aquela mensagem. Variável desconhecida no texto é recusada na validação.
- **Validação única** `validarFluxo(f: Fluxo): string[]` (lista de erros em português, vazia = válido), em `packages/shared`, usada pela API (recusa) e pela tela (mostra). Regras: ids únicos; `inicio` existe e é `menu`; todo `destino` existe; 1 a 9 opções por menu, rótulo 1 a 60 caracteres, texto 1 a 800; sem nó inacessível a partir de `inicio` (aviso, não erro); no máximo 30 nós; no máximo 1 nó `agendar` e 1 nó `meus` (a conversa guarda um estado só por bloco); texto sem variável desconhecida.
- **Fluxo padrão** `FLUXO_PADRAO` (constante em `packages/shared`): menu "Olá! Sou o assistente de agendamento de {salao}. Responda com o número da opção:" com `1) Agendar` → nó `agendar`, `2) Meus agendamentos` → nó `meus`. Mesmos textos de hoje.

## 2. Persistência (`apps/api`)

Tabela `fluxos_bot` (Prisma `FluxoBot`, mapeada), uma por salão:

| campo | tipo | nota |
|---|---|---|
| `id` | uuid | |
| `estabelecimentoId` | uuid, único | cascata; entrar em `CAMPO_TENANT` em `prisma.service.ts` |
| `rascunho` | Json? | o que o dono está editando; não vale para o cliente |
| `publicado` | Json? | o que o bot usa; `null` = usa `FLUXO_PADRAO` |
| `publicadoEm` | timestamptz? | |
| `atualizadoEm` | timestamptz | |

Migration nova `2026111x…_fluxo_bot`. O `estabelecimentoId` entra no mapa de isolamento por salão, como `ConversaBot`.

## 3. API (`apps/api/src/fluxo-bot/`, módulo novo)

Só o dono (`@Papeis(Papel.DONO)`). Throttle moderado. Corpo validado com `validarFluxo` (erro 400 com a lista).

| Rota | Faz | Resposta |
|---|---|---|
| `GET /bot/fluxo` | rascunho (ou publicado, ou padrão, nessa ordem) e flags | `{ fluxo: Fluxo, temRascunho: boolean, publicadoEm: string \| null, usandoPadrao: boolean }` |
| `PUT /bot/fluxo` | salva o rascunho (valida) | mesma forma |
| `POST /bot/fluxo/publicar` | valida o rascunho e copia para `publicado` | mesma forma |
| `POST /bot/fluxo/descartar` | apaga o rascunho (volta ao publicado) | mesma forma |
| `POST /bot/fluxo/padrao` | volta ao fluxo padrão: `publicado = null`, apaga rascunho | mesma forma |

Tipos de resposta em `packages/shared`. Erros: 400 com `message` clara em português.

## 4. Motor do bot (`apps/api/src/whatsapp/bot.service.ts`)

O `BotService` continua sendo o motor; ele passa a ler o fluxo publicado em vez de ter o menu fixo no código.

- O fluxo publicado do salão é lido a cada mensagem (uma consulta; sem cache nesta fase).
- **Estado da conversa**: hoje `estado` é `'MENU'` ou um estado de passo. Novo: `'MENU'` continua significando "no nó atual de menu"; o id do nó fica em `dados.no`. Os estados internos do agendamento (`PROF`, `SERV`, `DIA`, `HORA`, `NOME`, `CONFIRMAR`) e do "meus" (`MEUS`, `ACAO`, `REM_DIA`, `REM_HORA`, `REM_CONFIRMAR`) ficam como estão. Conversa antiga sem `dados.no` cai em `fluxo.inicio`.
- **Nó `menu`**: mostra `texto` + `1) rótulo` … Resposta numérica válida vai ao `destino`; inválida repete o menu com "Não entendi." como hoje.
- **Nó `mensagem`**: envia `texto`; se tem `destino`, segue para ele (se for um `menu`, mostra o menu na mesma resposta, texto do nó e depois o do menu separados por linha em branco); se `null`, mostra o `inicio`.
- **Nó `agendar`** entra em `comecarAgendamento` (o código de hoje). **Nó `meus`** entra em `listarMeus`.
- **Textos editáveis dos blocos**: cada string fixa hoje dentro de `comecarAgendamento`, `perguntarServico`, `perguntarDia`, `perguntarHorario`, `resumo` (e as de erro/sucesso listadas no código) vira uma chave de `TextosAgendar`/`TextosMeus`, com o texto atual como padrão. A parte dinâmica (a lista numerada de profissionais, serviços, dias, horários) NÃO é editável e continua gerada pelo código; o dono edita só a frase de cabeçalho e as frases fixas. Lista inicial de chaves (o dev pode acrescentar chaves quando achar outra frase fixa, registrando aqui em "Decisões"): `perguntaProfissional`, `perguntaServico`, `perguntaDia`, `perguntaHorario`, `perguntaNome`, `resumoTitulo`, `avisoLgpd`, `agendado` (hoje vazio: a confirmação sai pela fila), `naoEntendi`, `cancelouTudo`, `semHorarios`; do `meus`: `listaTitulo`, `semAgendamentos`, `menuAcao`, `cancelado`, `remarcarConfirma`.
- **`0` / `voltar`**: volta ao nó de menu de onde o cliente entrou no bloco (guardado em `dados.origem`), ou ao `inicio`. As palavras `menu`, `inicio`, `comecar`, `recomecar` voltam ao `inicio`. Resposta de lembrete (`1`/`2`) e silêncio do atendimento humano: sem mudança.
- Fluxo inválido ou com nó inexistente em produção (não deveria acontecer): registra erro e cai no `FLUXO_PADRAO`.

## 5. Tela (`apps/web/src/app/features/bot/`, novo)

Rota `/<slug>/painel/bot`, só dono, com `PainelRotas` (`rotas.link('bot')`). Entrada pelo menu lateral do desktop e por um cartão em Ajustes ("Assistente virtual"); no celular, só pelo cartão de Ajustes (o editor é desktop-first, no celular mostra a lista de nós em formato de formulário, sem canvas, ver abaixo).

**Desktop (≥960px)**: canvas + painel lateral.
- Canvas: nós como cartões (`--surface`, `--shadow-card`, `--r-md`) em posição absoluta dentro de uma área rolável com fundo pontilhado leve (token, sem hex). Arrastar o cabeçalho do cartão move o nó (Pointer Events). As ligações são curvas SVG saindo de cada opção do menu (e do `destino` do nó mensagem) até o nó de destino, com seta. Nó `agendar` e nó `meus` têm cor de destaque (`--tint-bg`) e ícone, para o dono ver que são blocos prontos.
- Ligar: clique no pontinho de saída de uma opção e depois no cartão de destino (funciona com toque). Soltar o arrasto sobre um cartão também liga. Clique numa ligação a remove.
- Painel lateral do nó selecionado: edita `texto`, as opções do menu (adicionar, remover, reordenar com setas, rótulo, destino em lista), ou os textos do bloco pronto (campos com o padrão de hoje como placeholder e um botão "Voltar ao texto padrão" por campo). Mostra as variáveis permitidas.
- Barra de cima: "Adicionar nó" (Menu, Mensagem; Agendar e Meus aparecem desligados se já existem), "Salvar rascunho" (automático com debounce de 1,5s e botão), "Publicar", "Descartar alterações", "Voltar ao padrão" (com confirmação). Estado visível: "Rascunho não publicado" / "Publicado em dd/MM HH:mm" / "Padrão".
- **Simulador** (coluna recolhível): conversa de teste que roda o fluxo NO NAVEGADOR (só nós menu e mensagem; ao chegar num bloco pronto mostra "[bloco de agendamento: o cliente escolhe profissional, serviço e horário aqui]" e termina). Sem chamar a API nem mandar WhatsApp.
- Validação ao vivo com `validarFluxo`: erros num banner e no nó afetado; "Publicar" desligado enquanto houver erro, mostrando o motivo (regra do DESIGN.md).

**Celular**: lista de nós em `.group`/`.row`; tocar abre a edição do nó em tela cheia (mesmos campos do painel lateral). Sem canvas.

Segue o design system: sem hex nos componentes, tokens, tema escuro, `.banner`, `.btn`, `.group`; acessibilidade (nós alcançáveis por teclado, setas movem o nó 8px, rótulos nos botões). Sem dependência nova de biblioteca de grafos: o canvas é feito à mão (SVG + Pointer Events), porque são no máximo 30 nós e o visual precisa seguir os tokens. Se o dev achar que isso estoura, registra em "Decisões" antes de trazer uma biblioteca.

## 6. Divisão de trabalho e ordem

1. **Backend (haiku dev → sonnet revisor)**: `packages/shared/fluxo-bot.ts` (tipos, `validarFluxo`, `FLUXO_PADRAO`, textos padrão) → migration + modelo Prisma + `CAMPO_TENANT` → módulo `fluxo-bot` (rotas da seção 3) → refatoração do `BotService` (seção 4). Testes: unitário do `validarFluxo`; e2e das rotas; e2e do bot com fluxo customizado (opção 3 de resposta fixa, submenu, `0` volta, fluxo inválido cai no padrão, rascunho não afeta o cliente); toda a suíte atual do bot sem alteração.
2. **Frontend (haiku dev → sonnet revisor)**: só começa depois do passo 1.1 (tipos e `validarFluxo` prontos) e usa mock das rotas até o back terminar. Testes Karma do editor (adicionar nó, ligar, remover ligação, validação bloqueia publicar, simulador).
3. **Integração (agente principal)**: front contra back de verdade, Chrome real, fluxo padrão idêntico ao de hoje, depois teste no WhatsApp real pelo dono.
4. **Segurança** (revisor sonnet obrigatório): rotas só do dono; isolamento por salão (um salão nunca lê nem grava fluxo de outro); texto do dono é enviado ao cliente como texto puro (nunca interpretado como HTML ou comando); limites de tamanho.

Comunicação entre os subagentes: este arquivo (seção "Decisões") e `SendMessage` direto. Commits só quando o dono pedir.

## 7. Fora do escopo desta fase

Condições, variáveis livres, perguntas de texto livre, nó "falar com atendente", horário comercial do bot, vários fluxos por salão, histórico de versões, cache do fluxo, editar a parte dinâmica das listas. Ficam como candidatos para uma fase 2 se o dono pedir.

## Decisões

(os subagentes registram aqui qualquer mudança de contrato)

**Parte 1 do backend (revisão, 2026-11-14)**
- Chaves de texto acrescentadas além da lista da seção 4 (todas com o texto de hoje como padrão em `TEXTOS_PADRAO_*`): `TextosAgendar`: `nomeInvalido`, `semDias`, `diaLotado`; `TextosMeus`: `listaRodape`, `remarcarMantido` ("Tudo bem, mantive o horário como estava. Digite menu para outras opções.", frase de `REM_CONFIRMAR` no bot atual). `agendado` fica com padrão `''` (a confirmação sai pela fila). A parte 4 deve usar estas chaves.
- `validarFluxo` agora RECUSA campos desconhecidos (raiz, nó, opção, textos), inclusive `__proto__` e `constructor`. O que passa na validação é exatamente o que fica salvo. A tela só pode mandar os campos do tipo `Fluxo`, sem metadados de UI.
- `validarFluxo` com mais de 30 nós devolve só o erro do limite (não varre o resto). Trechos vindos de fora são cortados em 40 caracteres nas mensagens de erro, e a API devolve no máximo 10 erros no `message` do 400.
- `validarFluxo` também recusa ciclo só de nós `mensagem` (o bot giraria sem parar). `avisosFluxo(f)` (exportada) devolve os nós inacessíveis como aviso; a API não os devolve nesta fase, a tela pode chamar.
- Texto com `{algo}` fora da lista de variáveis é recusado em qualquer lugar, inclusive `${x}`: o dono não consegue escrever chaves literais.
- Limite do corpo: o padrão do Nest/Express (100 KB, 413 acima disso). Sem rota própria com limite maior.

**Parte 2 do motor (contrato técnico, 2026-11-14)**
- `FluxoBotService` expõe uma leitura interna do **publicado** para o bot. Ela faz uma única consulta por mensagem, nunca considera o rascunho e devolve clone de `FLUXO_PADRAO` se não houver publicado ou se o JSON persistido não passar novamente em `validarFluxo`. O fallback registra erro sem incluir texto do cliente ou conteúdo inteiro do fluxo no log.
- `FluxoBotModule` exporta esse serviço e `WhatsappModule` o importa. Não haverá dependência circular: o módulo de fluxo não importa WhatsApp.
- `Dados` da conversa passa a guardar `no` (id do menu ou do bloco pronto em uso) e `origem` (menu que abriu um bloco pronto). Conversas antigas, expiradas, ou com id inexistente começam em `fluxo.inicio`. Estados internos de agendar e meus continuam iguais; apenas os textos e o retorno de `0`/`voltar` vêm do nó ativo.
- O motor resolve o fluxo uma vez em `receber`, antes de decidir. `menu`, `inicio`, `comecar` e `recomecar` sempre mostram `fluxo.inicio`; resposta de lembrete e bloqueio por atendimento humano permanecem antes da navegação de nós.
- A execução de nós segue no máximo `nos.length` nós por resposta. Assim, uma cadeia válida de mensagens chega ao menu/bloco final; se o dado persistido ou o fluxo produzir nó inexistente, ciclo ou limite excedido, registra erro e recomeça pelo `FLUXO_PADRAO` sem responder mais de uma vez.
- Interpolação aceita somente as variáveis já validadas, substitui dados ausentes por string vazia e envia texto puro. Textos dos blocos usam `TEXTOS_PADRAO_AGENDAR` e `TEXTOS_PADRAO_MEUS` como fallback por chave; listas de profissionais, serviços, dias e horários continuam código fixo.
- Testes e2e da parte 2: fluxo padrão mantém a suíte de bot; publicado com opção 3 para mensagem livre; submenu; `0` volta ao menu de origem; rascunho não altera cliente; JSON publicado inválido e nó salvo inexistente caem no padrão; textos customizados de agendar e meus aparecem; tenant A nunca usa o publicado de B. Cobrir lembrete `1`/`2` e atendimento humano sem regressão.
