import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { LIMITE_NOS_FLUXO, type Fluxo, type NoFluxo, type TipoNo } from '@hora-h/shared';
import { IconComponent } from '../../shared/icon.component';
import { ROTULO_TIPO_NO, errosDoNo, motivoSemAtendente, resumoNo } from './fluxo-editor';

const ROTULO_ADICIONAR: { tipo: TipoNo; rotulo: string }[] = [
  { tipo: 'menu', rotulo: 'Menu' },
  { tipo: 'mensagem', rotulo: 'Mensagem' },
  { tipo: 'agendar', rotulo: 'Agendar' },
  { tipo: 'meus', rotulo: 'Meus agendamentos' },
  { tipo: 'atendente', rotulo: 'Atendente' },
];

/** Lista das etapas do fluxo: usada no celular e, até o canvas existir, no desktop. Tocar numa etapa a seleciona. */
@Component({
  selector: 'app-fluxo-lista',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent],
  styles: `
    .etapa {
      display: flex;
      align-items: center;
      width: 100%;
      min-height: var(--tap);
      padding: 12px var(--gutter);
      text-align: left;
      color: var(--ink);
      background: transparent;
      border: 0;
      cursor: pointer;
    }
    .etapa:hover { background: var(--sage-50); }
    .etapa[aria-current='true'] { background: var(--tint-bg); }
    .etapa__texto { display: grid; gap: 2px; min-width: 0; flex: 1; }
    .etapa__resumo { overflow-wrap: anywhere; font-weight: 600; }
    .etapa__erro { color: var(--bad); font-size: var(--fs-caption); }
    .etapa__linha { display: flex; align-items: center; gap: 6px; min-width: 0; }
    .etapa--atendente { background: var(--wait-bg); box-shadow: inset 3px 0 0 var(--wait); }
    .selo { display: inline-block; flex: none; padding: 0 8px; border-radius: var(--r-ctl); font-size: var(--fs-caption); font-weight: 600; line-height: 18px; background: var(--wait-bg); color: var(--wait); }
    .etapa--erro { box-shadow: inset 3px 0 0 var(--bad); }
    .adicionar { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; padding: 12px var(--gutter); }
    .adicionar .btn { min-height: var(--tap); }
    .limite { margin: 0; padding: 0 var(--gutter) 12px; color: var(--ink-2); font-size: var(--fs-caption); }
  `,
  template: `
    <p class="group__header">Etapas</p>
    <div class="group">
      @for (no of fluxo().nos; track no.id) {
        <button
          type="button"
          class="etapa"
          [class.etapa--erro]="temErro(no)"
          [class.etapa--atendente]="no.tipo === 'atendente'"
          [attr.aria-current]="no.id === selecionadoId() ? 'true' : null"
          (click)="selecionar.emit(no.id)"
        >
          <span class="etapa__texto">
            <span class="etapa__linha">
              @if (no.tipo === 'atendente') { <hh-icon nome="users" /> }
              <span class="kicker">{{ rotuloDe(no) }}@if (no.id === fluxo().inicio) { · início }</span>
              @if (no.tipo === 'atendente') { <span class="selo">Pede atendente</span> }
            </span>
            <span class="etapa__resumo">{{ resumoDe(no) }}</span>
            @if (temErro(no)) { <span class="etapa__erro">{{ primeiroErro(no) }}</span> }
          </span>
        </button>
      }
    </div>

    <p class="group__header">Adicionar etapa</p>
    <div class="group">
      <div class="adicionar">
        @for (op of opcoesAdicionar(); track op.tipo) {
          <button type="button" class="btn" [disabled]="op.bloqueado" (click)="adicionar.emit(op.tipo)">{{ op.rotulo }}</button>
        }
      </div>
      @if (nosCheios()) {
        <p class="limite">Limite de {{ limiteNos }} etapas atingido.</p>
      } @else if (motivoAtendente(); as motivo) {
        <p class="limite">{{ motivo }}</p>
      }
    </div>
    <p class="group__footer">Agendar, Meus agendamentos e Atendente existem uma vez cada. Os blocos prontos são do sistema: o cliente escolhe os horários ali. O atendente termina a conversa e avisa a equipe.</p>
  `,
})
export class FluxoListaComponent {
  readonly fluxo = input.required<Fluxo>();
  readonly erros = input<string[]>([]);
  readonly selecionadoId = input<string | null>(null);

  readonly selecionar = output<string>();
  readonly adicionar = output<TipoNo>();

  protected readonly limiteNos = LIMITE_NOS_FLUXO;
  protected readonly nosCheios = computed(() => this.fluxo().nos.length >= LIMITE_NOS_FLUXO);

  protected readonly opcoesAdicionar = computed(() => {
    const nos = this.fluxo().nos;
    const cheio = this.nosCheios();
    return ROTULO_ADICIONAR.map((op) => {
      const jaExiste = (op.tipo === 'agendar' || op.tipo === 'meus' || op.tipo === 'atendente') && nos.some((n) => n.tipo === op.tipo);
      return { ...op, bloqueado: cheio || jaExiste };
    });
  });

  /** Motivo visível quando "Atendente" está desligado (não só no tooltip). Some quando o limite de nós já aparece. */
  protected readonly motivoAtendente = computed(() => (this.nosCheios() ? '' : motivoSemAtendente(this.fluxo())));

  protected rotuloDe(no: NoFluxo): string {
    return ROTULO_TIPO_NO[no.tipo];
  }

  protected resumoDe(no: NoFluxo): string {
    return resumoNo(no);
  }

  protected temErro(no: NoFluxo): boolean {
    return errosDoNo(this.erros(), no.id).length > 0;
  }

  protected primeiroErro(no: NoFluxo): string {
    return errosDoNo(this.erros(), no.id)[0] ?? '';
  }
}
