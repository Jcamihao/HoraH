import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { ConversaResumoDto } from '@hora-h/shared';
import { Api } from '../../core/api';
import { dataDoInstante, horaDoInstante, hojeNoFuso, rotuloDoDia } from '../../core/datas';
import { mensagemDeErro } from '../../core/errors';
import { EstabelecimentoStore } from '../../core/estabelecimento.store';
import { formatarWhatsapp } from '../../core/whatsapp';
import { NavbarComponent } from '../../shared/navbar.component';
import { PainelRotas } from '../../core/painel-rotas';

const INTERVALO_MS = 5000;

@Component({
  selector: 'app-conversas',
  imports: [RouterLink, NavbarComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    .avatar {
      flex: none;
      display: grid;
      place-items: center;
      width: 46px;
      height: 46px;
      border-radius: 50%;
      background: var(--orange-100);
      color: var(--orange-ink);
      font-weight: 700;
      font-size: 1.1rem;
    }
    .texto { min-width: 0; }
    .texto .row__title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .previa {
      display: block;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      color: var(--ink-2);
      font-size: var(--fs-small);
    }
    .quando { flex: none; display: grid; justify-items: end; gap: 6px; color: var(--ink-2); font-size: var(--fs-caption); font-variant-numeric: tabular-nums; }
    .nao-lidas {
      display: inline-grid;
      place-items: center;
      min-width: 22px;
      height: 22px;
      padding: 0 7px;
      border-radius: 999px;
      background: var(--orange-500);
      color: var(--surface);
      font-size: var(--fs-caption);
      font-weight: 700;
      font-variant-numeric: tabular-nums;
    }
    .vazio { text-align: center; padding: 48px var(--gutter); color: var(--ink-2); }
    .vazio strong { display: block; color: var(--ink); font-size: var(--fs-body); margin-bottom: 6px; }
  `,
  template: `
    <hh-navbar titulo="Conversas" />
    <main class="page page--wide page--tabbed">
      <h1 class="large-title">Conversas</h1>
      <p class="large-sub">Converse com os clientes pelo número do salão.</p>

      @if (erro()) { <p class="banner banner--bad" style="margin-top: 16px" role="alert">{{ erro() }}</p> }

      @if (!carregado()) {
        <div class="stack" style="margin-top: 24px" aria-busy="true"><div class="skeleton"></div><div class="skeleton"></div></div>
      } @else if (conversas().length) {
        <div class="group" style="margin-top: 24px">
          @for (c of conversas(); track c.telefone) {
            <a class="row row--link" [routerLink]="rotas.link('conversas', c.telefone)" [state]="{ nome: c.nome, naoLidas: c.naoLidas }">
              <span class="avatar" aria-hidden="true">{{ inicial(c) }}</span>
              <span class="row__main texto">
                <span class="row__title">{{ nomeDe(c) }}</span>
                @if (c.atendentePendente) { <span class="badge badge--wait" style="margin-top: 4px">Pediu atendente</span> }
                @if (c.humanoAtivo) { <span class="badge badge--ok" style="margin-top: 4px">Você está atendendo</span> }
                <span class="previa">{{ c.ultimaDirecao === 'ENVIADA' ? 'Você: ' : '' }}{{ c.ultimaMensagem }}</span>
              </span>
              <span class="quando">
                <time [attr.datetime]="c.ultimaEm">{{ quando(c) }}</time>
                @if (c.naoLidas > 0) { <span class="nao-lidas">{{ c.naoLidas > 99 ? '99+' : c.naoLidas }}</span> }
              </span>
            </a>
          }
        </div>
      } @else if (!erro()) {
        <div class="group vazio" style="margin-top: 24px">
          <strong>Nenhuma conversa ainda</strong>
          Quando um cliente escrever para o número do salão, a conversa aparece aqui.
        </div>
      }
    </main>
  `,
})
export class ConversasPage {
  protected readonly rotas = inject(PainelRotas);
  private readonly api = inject(Api);
  private readonly salaoStore = inject(EstabelecimentoStore);

  protected readonly conversas = signal<ConversaResumoDto[]>([]);
  protected readonly carregado = signal(false);
  protected readonly erro = signal('');

  private readonly fuso = computed(() => this.salaoStore.dados()?.fusoHorario ?? 'America/Sao_Paulo');
  private buscando = false;
  private temporizador?: ReturnType<typeof setInterval>;
  private readonly aoMudarAba = (): void => {
    if (document.visibilityState === 'visible') {
      void this.atualizar();
      this.ligarAtualizacao();
    } else {
      this.desligarAtualizacao();
    }
  };

  constructor() {
    void this.carregar();
    document.addEventListener('visibilitychange', this.aoMudarAba);
    this.ligarAtualizacao();
    inject(DestroyRef).onDestroy(() => {
      document.removeEventListener('visibilitychange', this.aoMudarAba);
      this.desligarAtualizacao();
    });
  }

  protected nomeDe(c: ConversaResumoDto): string {
    return c.nome ?? formatarWhatsapp(c.telefone);
  }

  protected inicial(c: ConversaResumoDto): string {
    return (c.nome ?? '').trim().charAt(0).toUpperCase() || '#';
  }

  protected quando(c: ConversaResumoDto): string {
    const fuso = this.fuso();
    const dia = dataDoInstante(c.ultimaEm, fuso);
    return dia === hojeNoFuso(fuso) ? horaDoInstante(c.ultimaEm, fuso) : rotuloDoDia(dia, hojeNoFuso(fuso));
  }

  private async carregar(): Promise<void> {
    try {
      await this.salaoStore.carregar();
    } catch {
      // sem o fuso do salão a hora usa o padrão; a lista ainda carrega
    }
    await this.atualizar();
  }

  /** Busca a lista. Uma busca por vez; falha depois de já ter dados não apaga a tela. */
  private async atualizar(): Promise<void> {
    if (this.buscando) return;
    this.buscando = true;
    try {
      this.conversas.set(await this.api.get<ConversaResumoDto[]>('/conversas'));
      this.erro.set('');
    } catch (e) {
      if (!this.conversas().length) this.erro.set(mensagemDeErro(e));
    } finally {
      this.buscando = false;
      this.carregado.set(true);
    }
  }

  private ligarAtualizacao(): void {
    if (this.temporizador || document.visibilityState !== 'visible') return;
    this.temporizador = setInterval(() => void this.atualizar(), INTERVALO_MS);
  }

  private desligarAtualizacao(): void {
    if (this.temporizador) clearInterval(this.temporizador);
    this.temporizador = undefined;
  }
}
