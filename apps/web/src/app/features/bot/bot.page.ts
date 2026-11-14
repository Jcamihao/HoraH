import { ChangeDetectionStrategy, Component, DestroyRef, HostListener, OnInit, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import type { Fluxo, TipoNo } from '@hora-h/shared';
import { EstabelecimentoStore } from '../../core/estabelecimento.store';
import { PainelRotas } from '../../core/painel-rotas';
import { NavbarComponent } from '../../shared/navbar.component';
import { BotFluxoService } from './bot-fluxo.service';
import { adicionarNo } from './fluxo-editor';
import { FluxoCanvasComponent } from './fluxo-canvas.component';
import { FluxoListaComponent } from './fluxo-lista.component';
import { FluxoPainelComponent } from './fluxo-painel.component';
import { FluxoSimuladorComponent } from './fluxo-simulador.component';

const MAXIMO_ERROS_NA_TELA = 5;

/**
 * Assistente virtual (`/<slug>/painel/bot`). Desktop (≥960px): canvas, painel do nó e simulador.
 * Celular: a lista de etapas, e o painel vira tela cheia ao tocar numa etapa (sem canvas).
 */
@Component({
  selector: 'app-bot',
  imports: [RouterLink, NavbarComponent, FluxoCanvasComponent, FluxoListaComponent, FluxoPainelComponent, FluxoSimuladorComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    .barra { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 16px; }
    .barra .btn { min-height: var(--tap); }
    .estado { margin: 0; flex: 1 1 100%; font-weight: 600; }
    .motivo { margin: 8px 0 0; color: var(--orange-ink); font-size: var(--fs-caption); }
    .banner { margin-top: 12px; }
    .banner ul { margin: 0; padding-left: 18px; }
    .banner .btn { min-height: var(--tap); margin-top: 8px; }
    .confirma { margin-top: 12px; }
    .confirma__botoes { display: flex; gap: 8px; flex-wrap: wrap; padding: 0 var(--gutter) 12px; }
    .confirma__botoes .btn { min-height: var(--tap); }
    .layout { display: grid; gap: 16px; margin-top: 16px; min-width: 0; }
    .col--canvas { background: var(--surface); border-radius: var(--r-group); box-shadow: var(--shadow-card); overflow: hidden; padding-bottom: 8px; }
    .col { min-width: 0; }
    .col--lista,
    .col--simulador { background: var(--surface); border-radius: var(--r-group); box-shadow: var(--shadow-card); padding-bottom: 8px; }
    .col--simulador { padding: 12px var(--gutter); }
    .col--painel { display: none; }
    .col--painel.col--aberto {
      display: block;
      position: fixed;
      inset: 0;
      z-index: 40;
      overflow-y: auto;
      padding: calc(12px + env(safe-area-inset-top)) var(--gutter) 24px;
      background: var(--bg);
    }
    @media (min-width: 960px) {
      .layout { grid-template-columns: minmax(200px, 1fr) minmax(0, 1.1fr) minmax(0, 0.9fr); align-items: start; }
      .layout--canvas { grid-template-columns: minmax(0, 1fr) minmax(300px, 380px); }
      .layout--canvas .col--canvas { grid-row: 1 / span 2; }
      .col--painel,
      .col--painel.col--aberto {
        display: block;
        position: static;
        inset: auto;
        z-index: auto;
        overflow: visible;
        padding: 0;
        background: none;
      }
      .col--painel { background: var(--surface); border-radius: var(--r-group); box-shadow: var(--shadow-card); padding: 12px var(--gutter); }
    }
  `,
  template: `
    <hh-navbar titulo="Assistente virtual" [voltar]="rotas.url('configuracoes')" rotulo="Ajustes" />
    <main class="page page--wide page--tabbed">
      <h1 class="large-title">Assistente virtual</h1>
      <p class="large-sub">Os menus e as mensagens que o bot do WhatsApp envia aos clientes.</p>

      @if (!servico.carregado()) {
        @if (servico.carregando()) {
          <div class="stack" style="margin-top: 24px" aria-busy="true"><div class="skeleton"></div><div class="skeleton"></div></div>
        } @else {
          <p class="banner banner--bad" role="alert" style="margin-top: 16px">
            {{ servico.mensagemErro() || 'Não foi possível carregar o assistente.' }}
          </p>
          <button type="button" class="btn btn--block" style="margin-top: 12px" (click)="servico.carregar()">Tentar de novo</button>
        }
      } @else {
        <div class="barra">
          <p class="estado" role="status">{{ estadoTexto() }}</p>
          <button type="button" class="btn" [disabled]="!podeSalvar()" (click)="salvarAgora()">
            {{ servico.salvando() ? 'Salvando…' : 'Salvar rascunho' }}
          </button>
          <button type="button" class="btn btn--filled" [disabled]="!podePublicar()" (click)="publicar()">
            {{ servico.publicando() ? 'Publicando…' : 'Publicar' }}
          </button>
          <button type="button" class="btn btn--plain" [disabled]="!podeDescartar()" (click)="confirmando.set('descartar')">Descartar alterações</button>
          <button type="button" class="btn btn--plain" [disabled]="servico.restrito()" (click)="confirmando.set('padrao')">Voltar ao padrão</button>
        </div>
        @if (motivoPublicar()) { <p class="motivo">Não dá para publicar: {{ motivoPublicar() }}</p> }

        @if (servico.restrito()) {
          <p class="banner" role="status">
            Sua assinatura está restrita: dá para ver o assistente, mas não salvar nem publicar.
            <a class="btn" [routerLink]="rotas.link('assinatura')">Ver assinatura</a>
          </p>
        }
        @if (servico.mensagemErro() && !servico.restrito()) { <p class="banner banner--bad" role="alert">{{ servico.mensagemErro() }}</p> }
        @if (erroAcao()) { <p class="banner banner--bad" role="alert">{{ erroAcao() }}</p> }
        @if (servico.erros().length) {
          <div class="banner banner--bad" role="alert">
            <p style="margin: 0 0 4px; font-weight: 600">Corrija antes de publicar:</p>
            <ul>
              @for (e of errosNaTela(); track e) { <li>{{ e }}</li> }
            </ul>
          </div>
        }
        @if (avisos().length) {
          <div class="banner" role="status">
            <p style="margin: 0 0 4px; font-weight: 600">Atenção (não impede publicar):</p>
            <ul>
              @for (a of avisos(); track a) { <li>{{ a }}</li> }
            </ul>
          </div>
        }
        @if (saidaPendente()) {
          <div class="banner banner--bad" role="alert">
            <p style="margin: 0">Não consegui salvar o rascunho: {{ servico.mensagemErro() || servico.erros()[0] || 'tente de novo.' }}</p>
            <button type="button" class="btn btn--plain" (click)="sairSemSalvar()">Sair sem salvar</button>
            <button type="button" class="btn" (click)="saidaPendente.set(false)">Ficar e corrigir</button>
          </div>
        }

        @if (confirmando(); as tipo) {
          <div class="group confirma" role="alertdialog" [attr.aria-label]="tipo === 'descartar' ? 'Descartar alterações' : 'Voltar ao padrão'">
            <p class="group__header">{{ tipo === 'descartar' ? 'Descartar alterações' : 'Voltar ao padrão' }}</p>
            <p class="row" style="margin: 0">
              {{ tipo === 'descartar'
                ? 'As alterações que não foram publicadas somem. O bot continua com o último fluxo publicado.'
                : 'O bot volta a usar o fluxo padrão. As alterações publicadas e o rascunho somem.' }}
            </p>
            <div class="confirma__botoes">
              <button type="button" class="btn btn--bad" (click)="confirmar(tipo)">
                {{ tipo === 'descartar' ? 'Sim, descartar' : 'Sim, voltar ao padrão' }}
              </button>
              <button type="button" class="btn" (click)="confirmando.set(null)">Cancelar</button>
            </div>
          </div>
        }

        <div class="layout" [class.layout--canvas]="largo()">
          @if (largo()) {
            <section class="col col--canvas">
              <app-fluxo-canvas
                [fluxo]="servico.fluxo()"
                [erros]="servico.erros()"
                [avisos]="avisos()"
                [selecionadoId]="selecionadoId()"
                (selecionar)="selecionar($event)"
                (alterar)="alterar($event)"
                (adicionar)="adicionar($event)"
              />
            </section>
          } @else {
            <section class="col col--lista">
              <app-fluxo-lista
                [fluxo]="servico.fluxo()"
                [erros]="servico.erros()"
                [selecionadoId]="selecionadoId()"
                (selecionar)="selecionar($event)"
                (adicionar)="adicionar($event)"
              />
            </section>
          }
          <section class="col col--painel" [class.col--aberto]="!!noSelecionado()">
            <app-fluxo-painel
              [fluxo]="servico.fluxo()"
              [no]="noSelecionado()"
              [erros]="servico.erros()"
              (alterado)="alterar($event)"
              (fechar)="selecionadoId.set(null)"
            />
          </section>
          <aside class="col col--simulador">
            <app-fluxo-simulador [fluxo]="servico.fluxo()" [salao]="nomeSalao()" />
          </aside>
        </div>
      }
    </main>
  `,
})
export class BotPage implements OnInit {
  protected readonly servico = inject(BotFluxoService);
  protected readonly rotas = inject(PainelRotas);
  private readonly salaoStore = inject(EstabelecimentoStore);
  private readonly router = inject(Router);

  /** Desktop (≥960px) mostra o canvas no lugar da lista. Lê a largura na abertura e acompanha a mudança. */
  protected readonly largo = signal(false);
  protected readonly selecionadoId = signal<string | null>(null);
  protected readonly erroAcao = signal('');
  protected readonly confirmando = signal<'descartar' | 'padrao' | null>(null);
  protected readonly saidaPendente = signal(false);
  private saidaLivre = false;
  private urlSaida: string | null = null;

  protected readonly noSelecionado = computed(() => {
    const id = this.selecionadoId();
    return id ? (this.servico.fluxo().nos.find((n) => n.id === id) ?? null) : null;
  });
  protected readonly nomeSalao = computed(() => this.salaoStore.dados()?.nome ?? '');
  protected readonly avisos = this.servico.avisos;
  protected readonly errosNaTela = computed(() => this.servico.erros().slice(0, MAXIMO_ERROS_NA_TELA));
  protected readonly motivoPublicar = computed(() => this.servico.erros()[0] ?? '');

  protected readonly estadoTexto = computed(() => {
    const s = this.servico.situacao();
    if (this.servico.sujo() || s.temRascunho) return 'Rascunho não publicado';
    if (s.usandoPadrao) return 'Padrão (ainda não editado)';
    return `Publicado em ${this.formatarData(s.publicadoEm)}`;
  });

  protected readonly podeSalvar = computed(
    () => !this.servico.restrito() && this.servico.sujo() && this.servico.erros().length === 0 && !this.servico.salvando(),
  );
  protected readonly podePublicar = computed(
    () => !this.servico.restrito() && this.servico.erros().length === 0 && !this.servico.publicando(),
  );
  protected readonly podeDescartar = computed(
    () => !this.servico.restrito() && (this.servico.sujo() || this.servico.situacao().temRascunho),
  );

  @HostListener('window:beforeunload', ['$event'])
  protected avisarFechamento(evento: BeforeUnloadEvent): void {
    if (!this.servico.sujo()) return;
    evento.preventDefault();
    evento.returnValue = '';
  }

  constructor() {
    const mq = typeof matchMedia === 'function' ? matchMedia('(min-width: 960px)') : null;
    if (mq) {
      this.largo.set(mq.matches);
      const ouvir = (e: MediaQueryListEvent): void => this.largo.set(e.matches);
      mq.addEventListener('change', ouvir);
      inject(DestroyRef).onDestroy(() => mq.removeEventListener('change', ouvir));
    }
  }

  ngOnInit(): void {
    void this.salaoStore.carregar().catch(() => undefined);
    void this.servico.carregar();
  }

  /** Guarda de saída (rota): salva o que estiver pendente. Se não der, segura a saída e avisa. */
  async podeSair(proximaUrl?: string): Promise<boolean> {
    if (this.saidaLivre || !this.servico.sujo()) return true;
    if (await this.servico.salvar()) return true;
    this.urlSaida = proximaUrl ?? null;
    this.saidaPendente.set(true);
    return false;
  }

  protected sairSemSalvar(): void {
    this.saidaLivre = true;
    this.saidaPendente.set(false);
    this.servico.abandonarPendente();
    void this.router.navigateByUrl(this.urlSaida ?? this.rotas.url());
  }

  protected alterar(fluxo: Fluxo): void {
    this.erroAcao.set('');
    this.servico.alterar(fluxo);
  }

  protected selecionar(id: string | null): void {
    this.selecionadoId.set(id);
  }

  protected adicionar(tipo: TipoNo): void {
    const fluxo = this.servico.fluxo();
    const n = fluxo.nos.length;
    const r = adicionarNo(fluxo, tipo, 60 + (n % 3) * 280, 60 + Math.floor(n / 3) * 160);
    if (r.erro) {
      this.erroAcao.set(r.erro);
      return;
    }
    this.erroAcao.set('');
    this.servico.alterar(r.fluxo);
    this.selecionadoId.set(r.fluxo.nos[r.fluxo.nos.length - 1].id);
  }

  protected async salvarAgora(): Promise<void> {
    await this.servico.salvar();
  }

  protected async publicar(): Promise<void> {
    this.erroAcao.set('');
    await this.servico.publicar();
  }

  protected async confirmar(tipo: 'descartar' | 'padrao'): Promise<void> {
    this.confirmando.set(null);
    if (tipo === 'descartar') await this.servico.descartar();
    else await this.servico.voltarAoPadrao();
    this.selecionadoId.set(null);
  }

  private formatarData(iso: string | null): string {
    if (!iso) return '';
    const fuso = this.salaoStore.dados()?.fusoHorario ?? 'America/Sao_Paulo';
    const partes = new Intl.DateTimeFormat('pt-BR', {
      timeZone: fuso,
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(new Date(iso));
    const v = (tipo: string): string => partes.find((p) => p.type === tipo)?.value ?? '';
    return `${v('day')}/${v('month')} ${v('hour')}:${v('minute')}`;
  }
}
