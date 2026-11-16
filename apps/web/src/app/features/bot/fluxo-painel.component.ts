import { ChangeDetectionStrategy, Component, computed, input, linkedSignal, output, signal } from '@angular/core';
import {
  LIMITE_OPCOES_MENU,
  LIMITE_TEXTO_FLUXO,
  TEXTOS_PADRAO_AGENDAR,
  TEXTOS_PADRAO_MEUS,
  type Fluxo,
  type NoFluxo,
} from '@hora-h/shared';
import {
  ROTULO_TIPO_NO,
  adicionarOpcao,
  definirInicio,
  desligar,
  editarRotulo,
  editarTexto,
  editarTextoBloco,
  errosDoNo,
  ligar,
  moverOpcao,
  removerNo,
  removerOpcao,
  resumoNo,
  type ResultadoEdicao,
} from './fluxo-editor';
import { FluxoFraseComponent, fraseAlterada } from './fluxo-frase.component';

/** Um item do fio da conversa: uma frase editável (chave) ou uma etiqueta cinza do sistema (etiqueta). */
interface ItemFio {
  chave?: string;
  titulo?: string;
  etiqueta?: string;
}

/** Frase de "Quando dá errado" / "Outros casos", com a explicação de quando ela aparece. */
interface Caso {
  chave: string;
  titulo: string;
  dica: string;
}

/**
 * Etiquetas e chaves batem com bot.service.ts: cada etiqueta é o que o código acrescenta em volta da frase.
 * Se o bot mudar, ajuste aqui.
 */
const FIO_AGENDAR: ItemFio[] = [
  { chave: 'perguntaProfissional', titulo: 'Pergunta do profissional' },
  { etiqueta: '[lista de profissionais]\n0) Voltar' },
  { chave: 'perguntaServico', titulo: 'Pergunta do serviço' },
  { etiqueta: '[lista de serviços, com duração e preço]\n0) Voltar' },
  { chave: 'perguntaDia', titulo: 'Pergunta do dia' },
  { etiqueta: '[lista dos dias livres]\n0) Voltar' },
  { chave: 'perguntaHorario', titulo: 'Pergunta do horário' },
  { etiqueta: '[lista dos horários livres]\n0) Voltar' },
  { chave: 'perguntaNome', titulo: 'Pergunta do nome' },
  { chave: 'resumoTitulo', titulo: 'Título do resumo' },
  { etiqueta: '[serviço com profissional e preço]\n[dia e horário por extenso]\nPara [nome do cliente]' },
  { chave: 'avisoLgpd', titulo: 'Aviso de uso dos dados (LGPD)' },
  { etiqueta: '1) Confirmar\n2) Cancelar' },
];

const FIO_MEUS: ItemFio[] = [
  { chave: 'listaTitulo', titulo: 'Título da lista' },
  { etiqueta: '[lista dos seus horários: dia, hora, serviço e profissional]' },
  { chave: 'listaRodape', titulo: 'Rodapé da lista' },
  { chave: 'menuAcao', titulo: 'Opções de um horário' },
  { etiqueta: 'Escolheu 1 (remarcar): dia e horário vêm das frases do bloco Agendar.' },
  { chave: 'remarcarConfirma', titulo: 'Confirmação da remarcação' },
  { etiqueta: 'Confirmou 1: a confirmação do novo horário sai pela fila.\nRecusou 2 (manter o horário):' },
  { chave: 'remarcarMantido', titulo: 'Quando o cliente mantém o horário' },
  { etiqueta: 'Escolheu 2 no menu de opções (cancelar):' },
  { chave: 'cancelado', titulo: 'Quando o horário é cancelado' },
];

const CASOS_AGENDAR: Caso[] = [
  { chave: 'naoEntendi', titulo: 'Quando a resposta não é entendida', dica: 'Quando a resposta não bate com nenhuma opção (na lista, no resumo e em Meus agendamentos). Vem antes do passo que se repete.' },
  { chave: 'nomeInvalido', titulo: 'Quando o nome é inválido', dica: 'Quando o nome vem com menos de 2 caracteres.' },
  { chave: 'cancelouTudo', titulo: 'Quando o cliente desiste', dica: 'Quando o cliente responde 2 (cancelar) no resumo.' },
  { chave: 'semHorarios', titulo: 'Quando não há horário livre', dica: 'Quando não há profissional com serviço disponível para o bot.' },
  { chave: 'semDias', titulo: 'Quando não há dia livre', dica: 'Quando não há dia livre nos próximos meses.' },
  { chave: 'diaLotado', titulo: 'Quando o dia lota na hora', dica: 'Quando, ao abrir os horários, não sobra nenhum livre.' },
];

const CASOS_MEUS: Caso[] = [
  { chave: 'semAgendamentos', titulo: 'Quando não há horário marcado', dica: 'Quando o cliente pede Meus agendamentos e não tem horário futuro marcado.' },
];

function textosDoTipo(no: NoFluxo): Record<string, string> {
  if (no.tipo === 'agendar') return { ...TEXTOS_PADRAO_AGENDAR };
  if (no.tipo === 'meus') return { ...TEXTOS_PADRAO_MEUS };
  return {};
}

/**
 * Edição do nó selecionado. No desktop fica ao lado da lista; no celular é a tela cheia.
 * Cada ação passa pelo editor puro: se der erro, mostra o motivo e não muda o fluxo.
 */
@Component({
  selector: 'app-fluxo-painel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FluxoFraseComponent],
  styles: `
    :host { display: block; }
    .cab { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 8px; }
    .titulo { margin: 0; font-size: 1.125rem; font-weight: 800; text-transform: uppercase; letter-spacing: -0.01em; }
    .contador { color: var(--ink-2); font-size: var(--fs-caption); font-variant-numeric: tabular-nums; }
    .erros { margin: 0 0 12px; padding-left: 18px; }
    .campo-area { min-height: 72px; padding-block: 12px; resize: vertical; line-height: 1.4; }
    .opcao { display: grid; gap: 8px; }
    .opcao__acoes { display: flex; gap: 8px; flex-wrap: wrap; }
    .icone { width: var(--tap); min-width: var(--tap); padding: 0; }
    button.row { border: 0; background: transparent; font: inherit; color: inherit; cursor: pointer; }
    button.row:disabled { cursor: default; opacity: 0.5; }
    .perigo { color: var(--bad); }
    .vars { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
    .vars .btn { min-height: var(--tap); }
    .btn { min-height: var(--tap); }
    .btn--plain { min-height: var(--tap); }
    .intro { margin: 0; padding: 12px var(--gutter) 0; color: var(--ink-2); font-size: var(--fs-small); }
    .resumo-bloco { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; padding: 4px var(--gutter); }
    .resumo-bloco__confirma { display: grid; gap: 8px; width: 100%; }
    .resumo-bloco__confirma p { margin: 0; font-size: var(--fs-small); }
    .fio { display: grid; gap: 4px; padding: 12px var(--gutter) 16px; }
    .etiqueta {
      margin: 0;
      padding: 3px 10px;
      color: var(--ink-2);
      font-size: var(--fs-caption);
      line-height: 1.25;
      white-space: pre-line;
      overflow-wrap: anywhere;
      background: var(--sage-50);
      border: 1px dashed var(--sep-strong);
      border-radius: var(--r-xs);
      user-select: none;
    }
    .alternar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      width: 100%;
      min-height: var(--tap);
      padding: 0 var(--gutter);
      font: inherit;
      text-align: left;
      color: var(--ink);
      background: transparent;
      border: 0;
      cursor: pointer;
    }
    .alternar__badge { color: var(--wait); font-size: var(--fs-caption); font-weight: 600; }
    .aviso-passos { margin: 0; padding: 0 var(--gutter) 10px; color: var(--ink-2); font-size: var(--fs-caption); }
  `,
  template: `
    @if (no(); as n) {
      <header class="cab">
        <h2 class="titulo">{{ rotuloDe(n) }}</h2>
        <button type="button" class="btn" (click)="fechar.emit()">Fechar</button>
      </header>

      @if (errosDoAtual().length) {
        <div class="banner banner--bad" role="alert">
          <ul class="erros">
            @for (e of errosDoAtual(); track e) { <li>{{ e }}</li> }
          </ul>
        </div>
      }
      @if (erro()) { <p class="banner banner--bad" role="alert">{{ erro() }}</p> }

      @if (n.tipo === 'menu' || n.tipo === 'mensagem') {
        <p class="group__header">{{ n.tipo === 'menu' ? 'Mensagem do menu' : 'Mensagem' }}</p>
        <div class="group">
          <div class="row row--field">
            <label for="painel-texto">Texto</label>
            <textarea id="painel-texto" class="input campo-area" rows="3" [value]="n.texto" (input)="textoDo($event)"></textarea>
            <span class="contador">{{ n.texto.length }}/{{ limiteTexto }}</span>
          </div>
        </div>
      }

      @if (n.tipo === 'atendente') {
        <p class="group__header">Mensagem do atendente</p>
        <div class="group">
          <div class="row row--field">
            <label for="painel-texto">Texto</label>
            <textarea id="painel-texto" #campoAtendente class="input campo-area" rows="3" [value]="n.texto" (input)="textoDo($event)"></textarea>
            <div class="vars">
              <button type="button" class="btn" [attr.aria-label]="'Inserir ' + marcaSalao + ': nome do salão'" (click)="inserirSalao(campoAtendente)">{{ marcaSalao }}</button>
              <span class="contador">{{ n.texto.length }}/{{ limiteTexto }}</span>
            </div>
            @if (variaveisForaDoSalao(n.texto); as fora) {
              <span class="contador">Só {{ marcaSalao }} sai neste texto. Vira vazio: {{ fora }}</span>
            }
          </div>
          <p class="group__footer">O bot manda este texto, fica calado para esse cliente e a equipe é avisada.</p>
        </div>
      }

      @if (n.tipo === 'menu') {
        <p class="group__header">Opções</p>
        <div class="group">
          @for (op of n.opcoes; track $index; let i = $index) {
            <div class="row row--field opcao">
              <label [for]="'rotulo-' + i">Opção {{ i + 1 }}</label>
              <input [id]="'rotulo-' + i" class="input" type="text" [value]="op.rotulo" (input)="rotuloDo(i, $event)" />
              <label [for]="'destino-' + i">Leva para</label>
              <select [id]="'destino-' + i" class="input" (change)="destinoDo(i, $event)">
                <option value="" [selected]="!op.destino">Escolha a etapa</option>
                @for (d of destinos(); track d.id) {
                  <option [value]="d.id" [selected]="op.destino === d.id">{{ d.rotulo }}</option>
                }
              </select>
              <div class="opcao__acoes">
                <button type="button" class="btn icone" [attr.aria-label]="'Subir a opção ' + (i + 1)" [disabled]="i === 0" (click)="mover(i, 'cima')">↑</button>
                <button type="button" class="btn icone" [attr.aria-label]="'Descer a opção ' + (i + 1)" [disabled]="i === n.opcoes.length - 1" (click)="mover(i, 'baixo')">↓</button>
                <button type="button" class="btn icone" [attr.aria-label]="'Remover a opção ' + (i + 1)" [disabled]="n.opcoes.length === 1" (click)="removerOpcaoNo(i)">×</button>
              </div>
            </div>
          }
          <div class="row">
            <button type="button" class="btn btn--block" [disabled]="n.opcoes.length >= limiteOpcoes" (click)="adicionarOpcaoNo()">Adicionar opção</button>
          </div>
          @if (n.opcoes.length >= limiteOpcoes) {
            <p class="group__footer">Máximo de {{ limiteOpcoes }} opções por menu.</p>
          } @else if (n.opcoes.length === 1) {
            <p class="group__footer">O menu precisa de pelo menos uma opção.</p>
          }
        </div>
      }

      @if (n.tipo === 'mensagem') {
        <p class="group__header">Depois da mensagem</p>
        <div class="group">
          <div class="row row--field">
            <label for="painel-destino">Vai para</label>
            <select id="painel-destino" class="input" (change)="destinoMensagem($event)">
              <option value="" [selected]="!n.destino">Terminar e voltar ao início</option>
              @for (d of destinos(); track d.id) {
                <option [value]="d.id" [selected]="n.destino === d.id">{{ d.rotulo }}</option>
              }
            </select>
          </div>
        </div>
      }

      @if (n.tipo === 'agendar' || n.tipo === 'meus') {
        <p class="group__header">Frases do bloco</p>
        <div class="group">
          <p class="intro">Na ordem em que o cliente recebe. Toque numa frase para editar. Etiquetas cinzas: o sistema monta, não se editam.</p>
          <div class="resumo-bloco">
            @if (alteradasDoBloco(n).length === 0) {
              <span class="contador">Todas no texto padrão</span>
            } @else {
              <span class="contador">{{ rotuloAlteradas(alteradasDoBloco(n).length) }}</span>
              @if (!confirmandoRestaurar()) {
                <button type="button" class="btn btn--plain" (click)="confirmandoRestaurar.set(true)">Restaurar todas</button>
              } @else {
                <div class="resumo-bloco__confirma" role="group" aria-label="Confirmar restauração">
                  <p>Os textos escritos por você neste bloco voltam ao padrão. Confirmar?</p>
                  <div>
                    <button type="button" class="btn" (click)="restaurarTodas(n)">Sim, restaurar todas</button>
                    <button type="button" class="btn btn--plain" (click)="confirmandoRestaurar.set(false)">Não, manter</button>
                  </div>
                </div>
              }
            }
          </div>
          <div class="fio">
            @for (item of fioDo(n); track $index) {
              @if (item.etiqueta) {
                <p class="etiqueta">{{ item.etiqueta }}</p>
              } @else if (item.chave) {
                <app-fluxo-frase
                  [id]="item.chave"
                  [titulo]="item.titulo ?? ''"
                  [texto]="textoDoBloco(n, item.chave)"
                  [padrao]="padraoDoBloco(n, item.chave)"
                  [aberta]="abertaChave() === item.chave"
                  (abrir)="abrirFrase(item.chave)"
                  (fechar)="abertaChave.set(null)"
                  (alterar)="textoBloco(item.chave, $event)"
                  (restaurar)="voltarAoPadrao(item.chave)"
                />
              }
            }
          </div>
          @if (n.tipo === 'agendar') {
            <p class="aviso-passos">Alguns passos podem ser pulados: com um só profissional o bot vai direto ao serviço, e cliente já conhecido não é perguntado o nome.</p>
          }
        </div>

        <p class="group__header">{{ n.tipo === 'agendar' ? 'Quando dá errado' : 'Outros casos' }}</p>
        <div class="group">
          <button
            type="button"
            class="alternar"
            aria-controls="casos-bloco"
            [attr.aria-expanded]="casosAbertos()"
            (click)="alternarCasos()"
          >
            <span>{{ casosAbertos() ? 'Ocultar' : 'Mostrar' }} {{ casosDo(n).length }} {{ casosDo(n).length === 1 ? 'frase' : 'frases' }}</span>
            @if (alteradasEm(n, casosDo(n)) > 0) {
              <span class="alternar__badge">{{ alteradasEm(n, casosDo(n)) }} alterada{{ alteradasEm(n, casosDo(n)) === 1 ? '' : 's' }}</span>
            }
          </button>
          @if (casosAbertos()) {
            <div id="casos-bloco" class="fio">
              @for (c of casosDo(n); track c.chave) {
                <app-fluxo-frase
                  [id]="c.chave"
                  [titulo]="c.titulo"
                  [dica]="c.dica"
                  [texto]="textoDoBloco(n, c.chave)"
                  [padrao]="padraoDoBloco(n, c.chave)"
                  [aberta]="abertaChave() === c.chave"
                  (abrir)="abrirFrase(c.chave)"
                  (fechar)="abertaChave.set(null)"
                  (alterar)="textoBloco(c.chave, $event)"
                  (restaurar)="voltarAoPadrao(c.chave)"
                />
              }
            </div>
          }
        </div>

        @if (n.tipo === 'agendar') {
          <p class="group__header">Mensagem extra de agendado</p>
          <div class="group">
            <p class="intro">Opcional. A confirmação normal já sai pela fila; deixe em branco para não enviar nada extra.</p>
            <div class="fio">
              <app-fluxo-frase
                id="agendado"
                titulo="Mensagem de agendado"
                vazio="Vazio: não envia nada extra"
                [texto]="textoDoBloco(n, 'agendado')"
                [padrao]="padraoDoBloco(n, 'agendado')"
                [aberta]="abertaChave() === 'agendado'"
                (abrir)="abrirFrase('agendado')"
                (fechar)="abertaChave.set(null)"
                (alterar)="textoBloco('agendado', $event)"
                (restaurar)="voltarAoPadrao('agendado')"
              />
            </div>
          </div>
        }
      }

      <p class="group__header">Etapa</p>
      <div class="group">
        @if (n.tipo === 'menu') {
          <button type="button" class="row row--link" [disabled]="ehInicio(n)" (click)="definirComoInicio(n)">
            <span class="row__main">
              <span class="row__title">{{ ehInicio(n) ? 'Esta é a primeira tela do bot' : 'Definir como início' }}</span>
              <span class="row__sub">É o menu que o cliente vê ao chamar o bot.</span>
            </span>
          </button>
        }
        <button type="button" class="row row--link" [disabled]="ehInicio(n)" (click)="remover(n)">
          <span class="row__main">
            <span class="row__title perigo">Remover etapa</span>
          </span>
        </button>
      </div>
      @if (ehInicio(n)) {
        <p class="group__footer">O início do fluxo não pode ser removido. Defina outro menu como início antes.</p>
      }
    } @else {
      <p class="group__footer">Escolha uma etapa para editar.</p>
    }
  `,
})
export class FluxoPainelComponent {
  readonly fluxo = input.required<Fluxo>();
  readonly no = input<NoFluxo | null>(null);
  readonly erros = input<string[]>([]);

  /** Novo fluxo depois de uma edição válida. */
  readonly alterado = output<Fluxo>();
  readonly fechar = output<void>();

  protected readonly erro = signal('');
  protected readonly limiteTexto = LIMITE_TEXTO_FLUXO;
  protected readonly limiteOpcoes = LIMITE_OPCOES_MENU;
  /** Única variável que o bloco Atendente interpola (o motor só troca {salao}). */
  protected readonly marcaSalao = '{salao}';

  /** Id do nó: quando muda (outro bloco ou etapa), o estado de abrir/fechar volta ao inicial. */
  private readonly idNo = computed(() => this.no()?.id ?? null);
  protected readonly abertaChave = linkedSignal({ source: this.idNo, computation: (): string | null => null });
  protected readonly casosAbertos = linkedSignal({ source: this.idNo, computation: (): boolean => false });
  protected readonly confirmandoRestaurar = linkedSignal({ source: this.idNo, computation: (): boolean => false });

  protected readonly errosDoAtual = computed(() => {
    const n = this.no();
    return n ? errosDoNo(this.erros(), n.id) : [];
  });

  /** Destinos possíveis: todas as etapas, com um rótulo que diz o que é cada uma. */
  protected readonly destinos = computed(() =>
    this.fluxo().nos.map((n) => ({ id: n.id, rotulo: `${ROTULO_TIPO_NO[n.tipo]}: ${resumoNo(n)}` })),
  );

  protected rotuloDe(no: NoFluxo): string {
    return ROTULO_TIPO_NO[no.tipo];
  }

  protected fioDo(no: NoFluxo): ItemFio[] {
    return no.tipo === 'agendar' ? FIO_AGENDAR : FIO_MEUS;
  }

  protected casosDo(no: NoFluxo): Caso[] {
    return no.tipo === 'agendar' ? CASOS_AGENDAR : CASOS_MEUS;
  }

  protected textoDoBloco(no: NoFluxo, chave: string): string {
    const textos = (no as unknown as { textos?: Record<string, string | undefined> }).textos ?? {};
    return textos[chave] ?? '';
  }

  /** Texto de fábrica da frase (vazio para a mensagem de agendado, que não tem padrão). */
  protected padraoDoBloco(no: NoFluxo, chave: string): string {
    return textosDoTipo(no)[chave] ?? '';
  }

  /** Chaves do bloco que têm texto próprio diferente do padrão. */
  protected alteradasDoBloco(no: NoFluxo): string[] {
    return Object.keys(textosDoTipo(no)).filter((c) => this.alterada(no, c));
  }

  protected alteradasEm(no: NoFluxo, casos: Caso[]): number {
    return casos.filter((c) => this.alterada(no, c.chave)).length;
  }

  private alterada(no: NoFluxo, chave: string): boolean {
    return fraseAlterada(this.textoDoBloco(no, chave), this.padraoDoBloco(no, chave));
  }

  /** Variáveis do texto que o atendente não usa (viram vazio no bot). Vazio = nenhuma. */
  protected variaveisForaDoSalao(texto: string): string {
    const nomes = [...texto.matchAll(/\{([^{}]*)\}/g)].map((m) => m[1]).filter((nome) => nome !== 'salao');
    return [...new Set(nomes)].map((nome) => `{${nome}}`).join(', ');
  }

  /** Insere {salao} na posição do cursor (ou no lugar da seleção), como as frases dos blocos. */
  protected inserirSalao(campo: HTMLTextAreaElement): void {
    const n = this.no();
    if (!n) return;
    const inicio = campo.selectionStart;
    const fim = campo.selectionEnd;
    const novo = campo.value.slice(0, inicio) + this.marcaSalao + campo.value.slice(fim);
    const r = editarTexto(this.fluxo(), n.id, novo);
    if (r.erro) {
      this.erro.set(r.erro);
      return;
    }
    // Direto no campo, antes de avisar o pai: o cursor fica depois da variável.
    campo.value = novo;
    const pos = inicio + this.marcaSalao.length;
    campo.focus();
    campo.setSelectionRange(pos, pos);
    this.aplicar(r);
  }

  protected rotuloAlteradas(n: number): string {
    return n === 1 ? '1 frase alterada' : `${n} frases alteradas`;
  }

  protected ehInicio(no: NoFluxo): boolean {
    return this.fluxo().inicio === no.id;
  }

  protected textoDo(evento: Event): void {
    const n = this.no();
    if (!n) return;
    this.aplicar(editarTexto(this.fluxo(), n.id, valorDe(evento)));
  }

  protected rotuloDo(indice: number, evento: Event): void {
    const n = this.no();
    if (!n) return;
    this.aplicar(editarRotulo(this.fluxo(), n.id, indice, valorDe(evento)));
  }

  /** Destino vazio tira a ligação; qualquer outro liga. */
  protected destinoDo(indice: number, evento: Event): void {
    const n = this.no();
    if (!n) return;
    const destino = valorDe(evento);
    this.aplicar(destino ? ligar(this.fluxo(), n.id, indice, destino) : desligar(this.fluxo(), n.id, indice));
  }

  protected destinoMensagem(evento: Event): void {
    const n = this.no();
    if (!n) return;
    const destino = valorDe(evento);
    this.aplicar(destino ? ligar(this.fluxo(), n.id, null, destino) : desligar(this.fluxo(), n.id, null));
  }

  protected mover(indice: number, sentido: 'cima' | 'baixo'): void {
    const n = this.no();
    if (!n) return;
    this.aplicar(moverOpcao(this.fluxo(), n.id, indice, sentido));
  }

  protected removerOpcaoNo(indice: number): void {
    const n = this.no();
    if (!n) return;
    this.aplicar(removerOpcao(this.fluxo(), n.id, indice));
  }

  protected adicionarOpcaoNo(): void {
    const n = this.no();
    if (!n) return;
    this.aplicar(adicionarOpcao(this.fluxo(), n.id));
  }

  /** Recolher a seção também fecha a frase aberta dentro dela. */
  protected alternarCasos(): void {
    this.casosAbertos.set(!this.casosAbertos());
    this.abertaChave.set(null);
  }

  /** Abrir uma frase fecha a anterior: só um campo aberto por vez. */
  protected abrirFrase(chave: string): void {
    this.abertaChave.set(chave);
  }

  protected textoBloco(chave: string, valor: string): void {
    const n = this.no();
    if (!n) return;
    this.aplicar(editarTextoBloco(this.fluxo(), n.id, chave, valor));
  }

  protected voltarAoPadrao(chave: string): void {
    const n = this.no();
    if (!n) return;
    this.aplicar(editarTextoBloco(this.fluxo(), n.id, chave, ''));
  }

  /** Uma única emissão: encadeia editarTextoBloco para cada frase alterada. */
  protected restaurarTodas(no: NoFluxo): void {
    let r: ResultadoEdicao = { fluxo: this.fluxo() };
    for (const chave of this.alteradasDoBloco(no)) {
      r = editarTextoBloco(r.fluxo, no.id, chave, '');
      if (r.erro) break;
    }
    this.confirmandoRestaurar.set(false);
    this.aplicar(r);
  }

  protected definirComoInicio(no: NoFluxo): void {
    this.aplicar(definirInicio(this.fluxo(), no.id));
  }

  /** Remove e fecha: a etapa some da lista, então não faz sentido continuar editando ela. */
  protected remover(no: NoFluxo): void {
    const r = removerNo(this.fluxo(), no.id);
    if (r.erro) {
      this.erro.set(r.erro);
      return;
    }
    this.erro.set('');
    this.alterado.emit(r.fluxo);
    this.fechar.emit();
  }

  private aplicar(r: ResultadoEdicao): void {
    if (r.erro) {
      this.erro.set(r.erro);
      return;
    }
    this.erro.set('');
    this.alterado.emit(r.fluxo);
  }
}

function valorDe(evento: Event): string {
  return (evento.target as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement).value;
}
