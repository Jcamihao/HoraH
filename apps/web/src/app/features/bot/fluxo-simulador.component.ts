import { ChangeDetectionStrategy, Component, input, OnInit, signal } from '@angular/core';
import type { Fluxo } from '@hora-h/shared';
import { type Balao, type EstadoSimulador, iniciar, responder } from './fluxo-simulador';

/** Conversa de teste no navegador. Nunca chama a API nem manda WhatsApp. */
@Component({
  selector: 'app-fluxo-simulador',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host { display: block; }
    .cab { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
    .titulo { margin: 0; font-size: var(--fs-small); font-weight: 700; }
    .acoes { display: flex; gap: 8px; }
    .acoes .btn { min-height: var(--tap); }
    .ajuda { margin: 8px 0 0; color: var(--ink-2); font-size: var(--fs-caption); }
    .fio {
      display: flex;
      flex-direction: column;
      gap: 8px;
      margin: 12px 0;
      max-height: 60vh;
      overflow-y: auto;
      padding: 12px;
      border-radius: var(--r-md);
      background: var(--off-bg);
    }
    .balao {
      align-self: flex-start;
      max-width: 88%;
      padding: 8px 12px;
      border-radius: var(--r-md);
      background: var(--surface);
      color: var(--ink);
      box-shadow: var(--shadow-card);
      font-size: var(--fs-small);
    }
    .balao--cliente { align-self: flex-end; background: var(--seg-on); color: var(--surface); }
    .balao__texto { white-space: pre-wrap; overflow-wrap: anywhere; }
    .envio { display: flex; gap: 8px; }
    .envio .input { flex: 1; min-width: 0; min-height: var(--tap); }
    .envio .btn { min-height: var(--tap); }
    .calado {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      margin: 0 0 12px;
      padding: 8px 12px;
      border-radius: var(--r-md);
      background: var(--wait-bg);
      box-shadow: inset 3px 0 0 var(--wait);
      font-size: var(--fs-small);
    }
    .calado .btn { min-height: var(--tap); }
  `,
  template: `
    <div class="cab">
      <h2 class="titulo">Conversa de teste</h2>
      <div class="acoes">
        <button type="button" class="btn" (click)="recomecar()">Recomeçar</button>
        <button type="button" class="btn" [attr.aria-expanded]="aberto()" (click)="aberto.set(!aberto())">
          {{ aberto() ? 'Recolher' : 'Mostrar' }} conversa
        </button>
      </div>
    </div>

    @if (aberto()) {
      <p class="ajuda">Roda o fluxo aqui no navegador. Nada é enviado ao WhatsApp. Os blocos prontos aparecem como um aviso.</p>
      <div class="fio" role="log" aria-live="polite" aria-label="Conversa de teste">
        @for (b of baloes(); track $index) {
          <div class="balao" [class.balao--cliente]="b.de === 'cliente'">
            <span class="balao__texto">{{ b.texto }}</span>
          </div>
        }
      </div>
      @if (calado()) {
        <div class="calado" role="status">
          <span>O bot está calado para este cliente: a equipe foi avisada. Mensagens seguintes não recebem resposta.</span>
          <button type="button" class="btn" (click)="recomecar()">Recomeçar</button>
        </div>
      }
      <form class="envio" (submit)="enviar($event)">
        <input class="input" type="text" aria-label="Mensagem de teste" placeholder="Escreva como o cliente" [value]="texto()" (input)="digitar($event)" />
        <button type="submit" class="btn btn--filled" [disabled]="!texto().trim()">Enviar</button>
      </form>
    }
  `,
})
export class FluxoSimuladorComponent implements OnInit {
  readonly fluxo = input.required<Fluxo>();
  readonly salao = input('');

  /** Em tela larga começa aberta; no celular começa recolhida para não tomar a tela. */
  readonly aberto = signal(typeof matchMedia === 'function' ? matchMedia('(min-width: 960px)').matches : true);
  protected readonly baloes = signal<Balao[]>([]);
  protected readonly texto = signal('');
  /** Bot calado (passou pelo atendente): mostra o aviso com o botão para recomeçar. */
  protected readonly calado = signal(false);
  private estado: EstadoSimulador | null = null;

  ngOnInit(): void {
    this.recomecar();
  }

  protected recomecar(): void {
    const r = iniciar(this.fluxo(), this.salao());
    this.estado = r.estado;
    this.baloes.set(r.baloes);
    this.calado.set(r.estado.calado);
    this.texto.set('');
  }

  protected digitar(evento: Event): void {
    this.texto.set((evento.target as HTMLInputElement).value);
  }

  protected enviar(evento: Event): void {
    evento.preventDefault();
    const entrada = this.texto().trim();
    if (!entrada) return;
    // Usa o fluxo do momento: se o dono acabou de editar, a conversa já vê a mudança.
    const base: EstadoSimulador = this.estado ?? iniciar(this.fluxo(), this.salao()).estado;
    const r = responder({ ...base, fluxo: this.fluxo(), salao: this.salao() }, entrada);
    this.estado = r.estado;
    this.baloes.update((atuais) => [...atuais, ...r.baloes]);
    this.calado.set(r.estado.calado);
    this.texto.set('');
  }
}
