# Contrato: frontend do editor de fluxo do assistente virtual

Complementa `.superpowers/sdd/fluxo-bot/contrato.md` (seção 5 é o desenho da tela; este arquivo é o plano de execução do frontend). O backend (rotas `/bot/fluxo*`, `validarFluxo`, `avisosFluxo`, `FLUXO_PADRAO`, textos padrão) está pronto e revisado; **o frontend não mexe em `apps/api`, `packages/shared` nem no banco**. Se faltar algo no shared, o agente registra em "Decisões" e avisa o agente principal; não edita.

Regra para todos os subagentes: **nunca rodar `prisma migrate`, `prisma db push`, `npm run dev`, nem tocar o banco de desenvolvimento (porta 5440).** Sem commit, push, reset, checkout destrutivo ou stash. Relatórios em caveman, curtos.

## O que já existe e deve ser usado

- Tipos e funções de `@hora-h/shared`: `Fluxo`, `NoFluxo`, `NoMenu`, `NoMensagem`, `NoAgendar`, `NoMeus`, `OpcaoMenu`, `TextosAgendar`, `TextosMeus`, `FluxoBotRespostaDto`, `validarFluxo(f): string[]`, `avisosFluxo(f): string[]`, `FLUXO_PADRAO`, `TEXTO_MENU_PADRAO`, `TEXTOS_PADRAO_AGENDAR`, `TEXTOS_PADRAO_MEUS`, `VARIAVEIS_FLUXO`, `LIMITE_NOS_FLUXO` (30), `LIMITE_OPCOES_MENU` (9), `LIMITE_TEXTO_FLUXO` (800), `LIMITE_ROTULO_FLUXO` (60).
- API (dono apenas), via `Api` de `core/api.ts` (`get/put/post`), todas devolvem `FluxoBotRespostaDto { fluxo, temRascunho, publicadoEm, usandoPadrao }`:
  - `GET /bot/fluxo`, `PUT /bot/fluxo` (corpo = `Fluxo`), `POST /bot/fluxo/publicar`, `POST /bot/fluxo/descartar`, `POST /bot/fluxo/padrao`.
  - Erros: 400 com `message` em português (use `mensagemDeErro` de `core/errors.ts`); 402 quando a assinatura está restrita (só leitura): mostrar `.banner` explicando e desligar os botões que gravam; 403 para quem não é dono (a rota já tem `soDono`).
  - `validarFluxo` recusa campos desconhecidos: o corpo do PUT leva **somente** os campos do tipo `Fluxo` (sem ids de UI, sem estado de seleção). Estado de UI (nó selecionado, zoom, painel aberto) vive fora do `Fluxo`.
- Padrões do app: `PainelRotas` (`rotas.link('bot')`), `soDono` + `cadastroConcluido` em `app.routes.ts` (copiar o bloco de `conversas`), `IconComponent` (`shared/icon.component.ts`; se precisar de um ícone novo, acrescentar o caso lá), `.group`/`.row`/`.btn`/`.banner` e tokens de `_tokens.scss`. Componentes standalone, `ChangeDetectionStrategy.OnPush`, signals, zoneless. **Sem hex nos componentes**; tema escuro funcionando; `apps/web/DESIGN.md` descreve as regras (mostrar o motivo quando algo está bloqueado, nunca só desabilitar). Sem biblioteca nova de grafos.

## Arquivos (todos em `apps/web/src/app/features/bot/`, exceto os de integração)

| Arquivo | Papel |
|---|---|
| `fluxo-editor.ts` (+ `.spec.ts`) | **Funções puras** sobre `Fluxo`, sem Angular, imutáveis (devolvem fluxo novo): `novoId(fluxo, tipo)`, `adicionarNo(fluxo, tipo, x, y)` (recusa `agendar`/`meus` duplicado e passar de 30), `removerNo(fluxo, id)` (limpa `destino` de quem apontava; se removeu o `inicio`, recusa), `moverNo(fluxo, id, x, y)`, `ligar(fluxo, origemId, indiceOpcao|null, destinoId)`, `desligar(fluxo, origemId, indiceOpcao|null)`, `adicionarOpcao`, `removerOpcao`, `moverOpcao(cima/baixo)`, `editarTexto`, `editarRotulo`, `editarTextoBloco(chave, valor)` (valor vazio = remove a chave = volta ao padrão), `definirInicio`. Toda função devolve o fluxo novo ou, se a operação for inválida, o mesmo fluxo e um motivo (`{ fluxo, erro?: string }`). |
| `fluxo-simulador.ts` (+ `.spec.ts`) | **Função pura** que roda o fluxo no navegador: `iniciar(fluxo, salao)` e `responder(estado, entrada)` → lista de balões (`{ de: 'bot'\|'cliente', texto }`) + estado. Só `menu` e `mensagem`. Regras iguais às do bot real (contrato do motor, seção 4 de `fluxo-bot/contrato.md`): menu mostra `texto` + `1) rótulo`; número válido vai ao destino; inválido responde "Não entendi." e repete o menu; mensagem com destino `menu` mostra o texto do nó, linha em branco, e o menu; destino `null` volta ao `inicio`; `menu`/`inicio`/`comecar`/`recomecar` voltam ao `inicio`; `0`/`voltar` volta ao menu de origem ou ao `inicio`. Ao chegar em `agendar`/`meus` mostra "[bloco de agendamento: o cliente escolhe profissional, serviço e horário aqui]" (ou "[bloco de meus agendamentos: …]") e volta ao `inicio` sem encerrar. Variáveis: `{salao}` vira o nome do salão; as demais viram um exemplo fixo ("Ana", "Corte", etc.), nunca ficam cruas. Limite de `nos.length` passos por resposta, como o motor. |
| `fluxo-layout.ts` (+ `.spec.ts`) | **Funções puras** de geometria: caminho SVG (curva de Bézier) de um ponto de saída até um nó de destino, tamanho do cartão por tipo, ponto de saída de cada opção, limites do canvas. |
| `bot-fluxo.service.ts` (+ `.spec.ts`) | Serviço `providedIn: 'root'` com signals: `fluxo` (rascunho local), `situacao` (`temRascunho`, `publicadoEm`, `usandoPadrao`), `erros` (`validarFluxo`), `avisos` (`avisosFluxo`), `salvando`, `publicando`, `mensagemErro`, `restrito` (402). Carrega com `GET`; salva rascunho com debounce de 1,5 s (e botão); `publicar()`, `descartar()`, `voltarAoPadrao()`. Descartar e voltar ao padrão pedem confirmação na página, não no serviço. Salvar não é chamado enquanto houver erro de validação (o servidor recusaria): a página mostra o motivo. |
| `bot.page.ts` (+ `.spec.ts`) | Página `/<slug>/painel/bot`: barra de cima, banners, escolhe entre desktop (canvas + painel lateral + simulador) e celular (lista). Título "Assistente virtual". |
| `fluxo-painel.component.ts` (+ spec) | Painel de edição do nó selecionado (também é a tela cheia de edição no celular). Menu: texto, lista de opções (rótulo, destino em `<select>`, subir/descer, remover, adicionar), "Definir como início". Mensagem: texto e destino (`<select>` com "Terminar e voltar ao início"). Agendar/Meus: um campo por chave de `TextosAgendar`/`TextosMeus`, com o texto padrão como `placeholder` e botão "Voltar ao texto padrão" por campo. Mostra as variáveis permitidas (`VARIAVEIS_FLUXO`) e o contador de caracteres. Botão "Remover nó". |
| `fluxo-lista.component.ts` (+ spec) | Celular (<960px): lista de nós em `.group`/`.row` (tipo, resumo do texto, erro do nó); tocar abre o `fluxo-painel` em tela cheia. Botão "Adicionar nó". Sem canvas. |
| `fluxo-canvas.component.ts` (+ spec) | Desktop (≥960px): área rolável com fundo pontilhado por token; nós como cartões em posição absoluta; ligações em `<svg>` com seta; arrastar o cabeçalho move o nó (Pointer Events, com `setPointerCapture`; limitar a coordenadas ≥ 0); ligar clicando no pontinho de saída da opção e depois no cartão de destino (também por toque); soltar o arrasto de uma saída sobre um cartão liga; clique numa ligação remove. Teclado: cartão focável, setas movem 8 px, Enter seleciona/abre o painel, Delete remove (com a regra de `removerNo`). Cartão `agendar`/`meus` com `--tint-bg` e ícone. Nó com erro de validação mostra borda de erro e o motivo ao selecionar. |
| `fluxo-simulador.component.ts` (+ spec) | Coluna recolhível com a conversa de teste (usa `fluxo-simulador.ts`); campo de texto + enviar; botão "Recomeçar". Nunca chama a API. |

Integração (arquivos existentes, mudança mínima):
- `app.routes.ts`: bloco `bot` (copiar o de `conversas`: `canActivate: [soDono, cadastroConcluido]`, `title: 'Assistente virtual | Hora H'`, `loadComponent`).
- `features/shell/shell.component.ts`: item "Assistente" (rótulo curto) entre "Conversas" e "Equipe", **só desktop** se o shell já separar menu lateral de abas; no celular a entrada é só pelo cartão de Ajustes. Se o shell não separa os dois, registrar em "Decisões" e perguntar ao agente principal antes de inventar. Atualizar `shell.component.spec.ts`.
- `features/configuracoes/configuracoes.page.ts`: linha `a.row.row--link` "Assistente virtual — Mensagens e menus do bot do WhatsApp." levando a `rotas.link('bot')`, junto de WhatsApp e Notificações.
- `apps/web/DESIGN.md`: acrescentar uma linha "Assistente virtual" na seção de telas (canvas, painel, simulador, lista no celular).

## Comportamento obrigatório

1. **Estado visível** na barra de cima: "Rascunho não publicado", "Publicado em dd/MM HH:mm" ou "Padrão (ainda não editado)".
2. **Publicar** desligado enquanto houver erro de `validarFluxo`, com o primeiro motivo visível ao lado ou abaixo do botão. Avisos (`avisosFluxo`) não bloqueiam, aparecem em banner discreto.
3. **Voltar ao padrão** e **Descartar alterações** pedem confirmação (diálogo da própria página; sem `window.confirm`).
4. Alterações não salvas: ao sair da página com rascunho local ainda não enviado, tentar salvar antes; se falhar, avisar. Não perder digitação ao receber a resposta do `PUT`.
5. Mudança no servidor enquanto edita (outra aba) não é tratada nesta fase; o `GET` só roda ao abrir.
6. Texto do dono é sempre exibido como texto (`{{ }}`/`textContent`); nunca `innerHTML`, nunca `bypassSecurityTrust*`.
7. Acessibilidade: todo botão tem rótulo, foco visível, o canvas é operável por teclado, o simulador tem `aria-live="polite"`.
8. Celular e tema escuro funcionam; sem rolagem horizontal da página; alvos de toque de pelo menos 44 px.

## Divisão de trabalho (um subagente por vez; haiku dev → sonnet revisor)

**Etapa A — lógica, serviço, página, painel e lista (sem canvas).** Entrega: `fluxo-editor.ts`, `fluxo-simulador.ts`, `fluxo-layout.ts`, `bot-fluxo.service.ts`, `bot.page.ts`, `fluxo-painel`, `fluxo-lista`, `fluxo-simulador.component`, rota, item de Ajustes, item do menu, `DESIGN.md`. No desktop, até a etapa B existir, a página mostra a lista (mesmo componente do celular) ao lado do painel e do simulador: já é usável. Testes: specs das funções puras (casos de borda: 30 nós, bloco duplicado, remover o início, ligar a si mesmo, 9 opções), do serviço (debounce, 400, 402, publicar bloqueado por erro), da página (estado visível, confirmar descartar/padrão, publicar desligado com motivo) e do simulador (fluxo padrão, submenu, mensagem livre, `0`, "Não entendi.", bloco pronto).

**Etapa B — canvas.** Entrega: `fluxo-canvas.component.ts` e seu spec, ligado em `bot.page.ts` para ≥960px (a lista fica só no celular). Testes: arrastar muda `x`/`y` e respeita ≥ 0, ligar por clique em saída e destino, ligar soltando sobre o cartão, clique numa ligação remove, setas movem 8 px, Delete respeita a regra do início, bloco pronto tem destaque e não tem saída.

Depois de cada etapa: revisor sonnet (lê o diff inteiro, roda build e `npm run test:web`, corrige, relata); em seguida o agente principal confere o diff, roda build e testes, e olha o resultado num Chrome real (puppeteer contra `localhost:4200` com a API simulada, desktop e celular, claro e escuro). A integração com o backend real e o teste no WhatsApp ficam com o agente principal e o dono.

Comandos: build `npm run build -w @hora-h/web`; testes `cd apps/web && CHROME_BIN=/home/caminhao/.cache/puppeteer/chrome/linux-148.0.7778.97/chrome-linux64/chrome npx ng test --watch=false --browsers=ChromeHeadlessCI` (hoje: 105 verdes; nenhum pode quebrar). Não há script de lint.

## Fora do escopo

Zoom/pan do canvas, desfazer/refazer, copiar/colar nós, arrastar para reordenar opções (usa setas), minimapa, histórico de versões, edição simultânea, condições, variáveis livres, perguntas de texto livre, nó "falar com atendente". Candidatos para depois se o dono pedir.

## Decisões

(os subagentes registram aqui qualquer mudança de contrato)

**Etapa A (dev, 2026-11-14)**
- Shell: o `shell.component` não tem dois componentes. Um só `<nav class="tabbar">` vira barra lateral no desktop (CSS, ≥960px) e abas no celular. Então o item "Assistente" entrou no mesmo `Aba` com `soDesktop: true`, e uma regra em `_layout.scss` (`.tabbar .so-desktop { display: none }` abaixo de 960px) esconde no celular. Não foi criado layout novo. Ícone `bot` acrescentado em `icon.component.ts`.
- Desktop, até a Etapa B: a página mostra lista + painel + simulador lado a lado (sem canvas). Celular: lista, e o painel vira tela cheia ao tocar numa etapa.
- Editor: remover um nó que uma opção de menu apontava deixa essa opção com `destino: ''` (a validação aponta "destino ausente"), porque `OpcaoMenu.destino` é obrigatório. Mensagem que apontava vai a `null`. Nova opção de menu e novo menu nascem com destino no próprio menu (válido). Novo nó `mensagem` nasce com destino `null`.
- Editor: `ligar` recusa a si mesmo (também para menu). Acrescentados helpers puros `ROTULO_TIPO_NO`, `resumoNo` e `errosDoNo` (casa erro com o nó pelo prefixo `Nó "<id>"`, com o corte de 40 do validador).
- Simulador: "0" e "voltar" em qualquer menu voltam ao início (os blocos são instantâneos no simulador, então não existe menu de origem aberto). Bloco pronto mostra marcador e volta ao início, e o menu do início vem na mesma resposta. Variável desconhecida vira vazio, nunca crua. Mensagem com destino a menu vira um balão só (texto, linha em branco, menu).
- Serviço: o PUT leva cópia do rascunho; a tela só monta campos do tipo `Fluxo` (o validador recusa qualquer outro, então um campo de UI quebraria o salvar). Resposta da API troca o rascunho local só se ele não mudou desde o envio (não apaga digitação). Publicar salva antes o que estiver pendente.
- Página: saída da rota (`canDeactivate`, inline em `app.routes.ts` com `import type` para não puxar a página no bundle principal). Se o salvar falhar, segura a saída e oferece "Sair sem salvar". `beforeunload` avisa se há rascunho não enviado.
- Painel: chaves de textos de bloco exibidas = todas de `TEXTOS_PADRAO_*` (inclui `agendado`, cujo padrão é vazio: placeholder explica "vazio = não envia mensagem extra").
- Testes novos: 127 (232 no total, todos verdes). Build web verde.
- NÃO verificado nesta etapa: visual em Chrome real (desktop/celular, claro/escuro) e integração com a API real. Isso é do agente principal.

**Etapa A (revisor sonnet, 2026-11-14)**
- Simulador alinhado ao motor real (`bot.service.ts`): menu = `texto`, linha em branco, opções; "Não entendi." vem como prefixo na mesma linha do menu (`Não entendi. Olá!...`); palavras `menu/inicio/comecar/recomecar` ignoram acento e caixa (`Início`, `começar`); `0`/`voltar` num menu que NÃO é o início leva ao início, e no próprio menu inicial não é opção (responde "Não entendi."); só um dígito de 1 a 9 vale como opção (`01` não). Divergências que continuam de propósito: blocos prontos viram marcador e voltam ao início (o motor entra no passo a passo); variáveis que o motor deixaria vazias (`{nome}` no menu) mostram o exemplo fixo.
- Serviço: `publicar()` captura a versão ANTES de salvar (digitação feita durante o salvar/publicar não é apagada pela resposta); `carregar()` zera `restrito`; novo `abandonarPendente()` (usado por "Sair sem salvar") cancela o envio agendado e libera a saída.
- Página usa `servico.avisos` (só aparece sem erro de validação) em vez de recalcular.
- Painel: `textarea` ganhou `padding-block` (`.input` tem padding vertical 0).
- NÃO verificado: visual em Chrome real; foco automático no diálogo de confirmação (hoje o foco não vai para o diálogo ao abrir; teclado precisa tabular até ele).

**Etapa B (dev, 2026-11-14)**
- Canvas: `fluxo-canvas.component.ts` (+ spec). Desktop (≥960px) troca a lista pelo canvas em `bot.page.ts` (`matchMedia('(min-width: 960px)')`, lido na construção e acompanhado por `change`). Celular segue com a lista.
- Canvas emite `alterar` (fluxo pronto, só pelo editor puro), `selecionar` (id ou null), `adicionar` (tipo). Os botões "Adicionar" moraram no canvas, porque a lista sai do desktop.
- Arrasto: o cartão acompanha o ponteiro na tela e só emite ao soltar (sem PUT a cada pixel). Setas: uma alteração por tecla (o serviço já tem debounce).
- Ligar: clique na saída (ponto) e depois no cartão; ou arrastar a saída e soltar sobre o cartão. Esc cancela. Erro do editor (ex.: ligar a si mesmo) fica no aviso e mantém o modo ligar.
- Ligações: `<path>` com stroke transparente de 12 px como área de clique, focável (Enter/Delete remove). Desligar pelo clique ou teclado.
- Layout (`fluxo-layout.ts`): acrescentados `posicaoArrastada`, `deslocamentoDaSeta`, `houveArrasto`, `cartaoEmPonto`, `saidasDoNo`, `ligacoesDoFluxo`, com testes.
- Desvio do contrato: o ponto de saída tem 32 px (área de clique) por causa do espaçamento de 32 px entre opções. No canvas desktop, o alvo fica abaixo dos 44 px que valem para o celular. Quem usa tela de toque grande nessa largura tem alvo menor.
- Tokens: só existentes (`--tint-bg`, `--sep-strong`, `--ok-bg`, `--wait-bg`, `--bad`, `--shadow-card`, etc.). Nenhum hex.
- Testes: 271 verdes no web (240 antes; +31: canvas 20, layout 8, página 3). Build web verde.
- NÃO verificado nesta etapa: visual em Chrome real (desktop/celular, claro/escuro) e foco/teclado de ponta a ponta fora do teste unitário. Isso é do agente principal.
- Pendência de marca (codeStage/CLAUDE.md): o manual pede Coffee Blue e Oat Cream; o Hora H usa a própria paleta (`_tokens.scss`). Não foi mudado. Dono decide.

**Etapa B (revisor sonnet, 2026-11-14)**
- Alvo de 44 px CUMPRIDO (a exceção de 32 px do dev foi revogada): a linha de cada opção do menu passou de 32 para 44 px (`ALTURA_OPCAO` em `fluxo-layout.ts`) e o pontinho de saída tem área clicável de 44x44 (`ALVO_SAIDA`, nunca maior que a linha, para alvos vizinhos não se sobreporem). Cartão de menu com 9 opções fica com 452 px de altura. Teste garante >= 44 e sem sobreposição.
- Corrigido: `lostpointercapture` agora encerra o gesto do ponteiro (cartão não fica "preso" se a captura se perde sem `pointerup`); foco volta ao canvas (`.tela`, `tabindex=-1`) ao remover nó ou ligação pelo teclado (antes o foco ia para o topo da página); Espaço seleciona o cartão como Enter; origem removida durante o modo ligar sai do modo em vez de travar; `user-select: none` no canvas (arrastar a saída não seleciona texto da página); área clicável da ligação de 12 para 16 px.
- Conferido sem mudança: posição do cursor usa `getBoundingClientRect` do canvas interno (já inclui rolagem); `setPointerCapture` só em cartão e saída; nenhum listener manual (tudo em template, nada vaza); sem `innerHTML`/`bypassSecurityTrust`/hex/`rgb(`/`confirm`.
- Limites que continuam: rolar a roda do mouse DURANTE um arrasto de cartão não acompanha (o cartão segue o delta do ponteiro, não a rolagem); `setPointerCapture` real e `touch-action` não são exercitados por teste unitário (eventos sintéticos); Backspace também remove nó (como Delete), sem desfazer.
- Testes: 297 verdes no web (271 + 26 novos). 22 mutantes manuais, todos mortos. NÃO verificado: visual em Chrome real, toque real.

- **Redesenho das frases do bloco (painel)**: as frases de Agendar e Meus agendamentos viraram balões (`app-fluxo-frase`, um aberto por vez) na ordem da conversa, com etiquetas cinzas do sistema (texto copiado de `bot.service.ts`). Formato salvo, validação e `editarTextoBloco` sem mudança. "Alterada" = texto próprio diferente do padrão; "Restaurar todas" encadeia `editarTextoBloco` e emite uma vez. Mensagem de agendado fica em seção própria. Não foi medida a altura no navegador (sem `npm run dev` por regra).

- **Redesenho das frases do bloco (revisor sonnet, 2026-11-14)**: "alterada" agora tem uma definição só, `fraseAlterada(texto, padrao)` em `fluxo-frase.component.ts` (texto sem espaços das pontas diferente de vazio e do padrão); texto só com espaços não conta, porque o bot (`textosDoFluxo`) ignora e usa o padrão. Contador, marca "alterada" e "Voltar ao texto padrão" usam a mesma função. O estado "alterada" saiu de dentro do balão e foi para a linha do título (o balão aponta para ele com `aria-describedby`); frase no padrão não mostra rótulo nenhum. Inserir variável usa o valor real do campo e posiciona o cursor na hora (não depende do pai re-renderizar); o aviso de limite some ao digitar e ao fechar. Recolher "Quando dá errado" fecha a frase aberta dentro. Dicas de "naoEntendi" (vale também no resumo e em Meus agendamentos) e "nomeInvalido" (2 caracteres) corrigidas contra `bot.service.ts`. Etiquetas e ordem do fio conferidas: sem mudança. Altura do painel de Agendar com 14 frases fechadas, 1440x900: 1.434 px (era 1.835 na entrega do dev; antes do redesenho a página tinha 3.497). Testes: 343 verdes no web. 24 mutantes manuais, todos mortos. Campo aberto de uma frase no padrão começa vazio com o padrão como placeholder (não pré-preenchido): decisão herdada, o dono pode preferir pré-preencher.
