import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterRenderEffect,
  computed,
  effect,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { LIMITE_TEXTO_FLUXO, VARIAVEIS_FLUXO } from '@hora-h/shared';

/**
 * Alterada = tem texto próprio que difere do padrão. Vazio, só espaços (o bot ignora e usa o padrão)
 * e igual ao padrão não contam. Única definição: contador, ponto e "Voltar ao texto padrão" usam esta.
 */
export function fraseAlterada(texto: string, padrao: string): boolean {
  return texto.trim() !== '' && texto !== padrao;
}

/**
 * Uma frase do bloco como balão de conversa. Tocar no balão abre o campo ali mesmo.
 * Componente burro: não guarda texto; quem decide e salva é o painel (via editarTextoBloco).
 */
@Component({
  selector: 'app-fluxo-frase',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host { display: block; }
    .frase { display: grid; gap: 2px; max-width: min(100%, 560px); }
    .frase__cab { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    .frase__titulo { color: var(--ink-2); font-size: var(--fs-caption); font-weight: 600; }
    .frase__estado { display: inline-flex; align-items: center; gap: 6px; color: var(--wait); font-size: var(--fs-caption); font-weight: 600; flex: none; }
    .frase__dica { margin: 0; color: var(--ink-2); font-size: var(--fs-caption); }
    .balao {
      display: grid;
      align-content: center;
      width: 100%;
      min-height: var(--tap);
      padding: 10px 14px;
      text-align: left;
      font: inherit;
      color: var(--ink);
      background: var(--surface);
      border: 1px solid var(--sep);
      border-radius: var(--r-md) var(--r-md) var(--r-md) var(--r-xs);
      box-shadow: var(--shadow-card);
      cursor: pointer;
    }
    .balao:hover { background: var(--press); }
    .frase--aberta .balao { border-color: var(--ink); }
    .balao__texto {
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
      overflow-wrap: anywhere;
      white-space: pre-line;
      line-height: 1.4;
    }
    .balao__texto--vazio { color: var(--ink-2); font-style: italic; }
    .ponto { width: 8px; height: 8px; border-radius: 50%; background: var(--tint); flex: none; }
    .editor { display: grid; gap: 10px; padding: 12px; background: var(--surface); border: 1px solid var(--sep-strong); border-radius: var(--r-md); }
    .editor label { font-size: var(--fs-caption); color: var(--ink-2); }
    .campo-area { min-height: 72px; padding-block: 12px; resize: vertical; line-height: 1.4; }
    .vars { display: flex; flex-wrap: wrap; gap: 8px; }
    .var {
      min-height: var(--tap);
      padding: 0 12px;
      font: inherit;
      font-size: var(--fs-caption);
      color: var(--ink);
      background: var(--surface);
      border: 1px solid var(--sep-strong);
      border-radius: var(--r-ctl);
      cursor: pointer;
    }
    .editor__rodape { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
    .contador { color: var(--ink-2); font-size: var(--fs-caption); font-variant-numeric: tabular-nums; }
    .btn--plain { min-height: var(--tap); padding: 0 8px; }
    .aviso { margin: 0; color: var(--bad); font-size: var(--fs-caption); }
  `,
  template: `
    <div class="frase" [class.frase--aberta]="aberta()" (keydown.escape)="esc()">
      <div class="frase__cab">
        <span class="frase__titulo">{{ titulo() }}</span>
        @if (alterada()) {
          <span class="frase__estado" [id]="'estado-' + id()"><span class="ponto" aria-hidden="true"></span>alterada</span>
        }
      </div>
      @if (dica()) { <p class="frase__dica">{{ dica() }}</p> }
      <button
        #balao
        type="button"
        class="balao"
        [id]="'balao-' + id()"
        [attr.aria-expanded]="aberta()"
        [attr.aria-controls]="'editor-' + id()"
        [attr.aria-describedby]="alterada() ? 'estado-' + id() : null"
        (click)="alternar()"
      >
        <span class="balao__texto" [class.balao__texto--vazio]="vazioExibido()">{{ exibido() }}</span>
      </button>

      @if (aberta()) {
        <div class="editor" [id]="'editor-' + id()">
          <label [for]="'texto-' + id()">Texto da frase</label>
          <textarea
            #campo
            [id]="'texto-' + id()"
            class="input campo-area"
            rows="2"
            [value]="texto()"
            [attr.maxlength]="limite"
            [placeholder]="padrao() || vazio()"
            (input)="digitou($event)"
          ></textarea>
          <div class="vars" role="group" aria-label="Variáveis que podem entrar na frase">
            @for (v of variaveis; track v.nome) {
              <button
                type="button"
                class="var"
                [attr.aria-label]="'Inserir ' + marca(v.nome) + ': ' + v.descricao"
                (click)="inserir(v.nome)"
              >{{ marca(v.nome) }}</button>
            }
          </div>
          <div class="editor__rodape">
            <span class="contador">{{ texto().length }}/{{ limite }}</span>
            @if (alterada()) {
              <button type="button" class="btn btn--plain" (click)="restaurar.emit()">Voltar ao texto padrão</button>
            }
          </div>
          @if (avisoLimite()) { <p class="aviso" role="alert">Esta frase já chegou ao limite de {{ limite }} caracteres.</p> }
        </div>
      }
    </div>
  `,
})
export class FluxoFraseComponent {
  /** Chave do texto (ex.: perguntaDia). Usada nos ids da tela. */
  readonly id = input.required<string>();
  readonly titulo = input.required<string>();
  readonly dica = input<string>('');
  /** Texto salvo pelo dono; vazio = usa o padrão. */
  readonly texto = input<string>('');
  /** Texto de fábrica. */
  readonly padrao = input<string>('');
  /** O que mostrar quando não há texto nem padrão (ex.: mensagem de agendado vazia). */
  readonly vazio = input<string>('');
  readonly aberta = input<boolean>(false);

  readonly abrir = output<void>();
  readonly fechar = output<void>();
  readonly alterar = output<string>();
  readonly restaurar = output<void>();

  protected readonly limite = LIMITE_TEXTO_FLUXO;
  protected readonly variaveis = VARIAVEIS_FLUXO;
  protected readonly avisoLimite = signal(false);

  private readonly balao = viewChild<ElementRef<HTMLButtonElement>>('balao');
  private readonly campo = viewChild<ElementRef<HTMLTextAreaElement>>('campo');

  /** Alterada = tem texto próprio que difere do padrão. Vazio ou igual ao padrão não conta. */
  protected readonly alterada = computed(() => fraseAlterada(this.texto(), this.padrao()));
  /** Só espaços vale como vazio: o bot ignora e manda o padrão. */
  private readonly proprio = computed(() => (this.texto().trim() === '' ? '' : this.texto()));
  protected readonly vazioExibido = computed(() => !this.proprio() && !this.padrao());
  protected readonly exibido = computed(() => this.proprio() || this.padrao() || this.vazio());

  constructor() {
    // Ao abrir, o cursor vai para o campo (teclado e leitor de tela seguem).
    afterRenderEffect(() => {
      if (this.aberta()) this.campo()?.nativeElement.focus();
    });
    // Fechou: o aviso de limite não pode reaparecer na próxima abertura.
    effect(() => {
      if (!this.aberta()) this.avisoLimite.set(false);
    });
  }

  protected alternar(): void {
    if (this.aberta()) this.fechar.emit();
    else this.abrir.emit();
  }

  /** Esc fecha o campo e devolve o foco ao balão. */
  protected esc(): void {
    if (!this.aberta()) return;
    this.fechar.emit();
    this.balao()?.nativeElement.focus();
  }

  protected marca(nome: string): string {
    return `{${nome}}`;
  }

  /** Insere a variável na posição do cursor (ou no lugar da seleção) e põe o cursor depois dela. */
  protected inserir(nome: string): void {
    const marca = this.marca(nome);
    const el = this.campo()?.nativeElement;
    // O valor do campo é a verdade: o texto do pai pode estar um passo atrás.
    const atual = el ? el.value : this.texto();
    const inicio = el ? el.selectionStart : atual.length;
    const fim = el ? el.selectionEnd : atual.length;
    const novo = atual.slice(0, inicio) + marca + atual.slice(fim);
    if (novo.length > this.limite) {
      this.avisoLimite.set(true);
      return;
    }
    this.avisoLimite.set(false);
    const pos = inicio + marca.length;
    if (el) {
      // Direto no campo, antes de avisar o pai: quando o valor do pai chegar igual, o cursor não se mexe.
      el.value = novo;
      el.focus();
      el.setSelectionRange(pos, pos);
    }
    this.alterar.emit(novo);
  }

  protected digitou(evento: Event): void {
    this.avisoLimite.set(false);
    this.alterar.emit(this.valorDe(evento));
  }

  protected valorDe(evento: Event): string {
    return (evento.target as HTMLTextAreaElement).value;
  }
}
