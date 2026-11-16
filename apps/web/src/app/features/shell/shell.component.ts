import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';
import { AlertaSomService } from '../../core/alerta-som.service';
import { AuthStore } from '../../core/auth.store';
import { NaoLidasStore } from '../../core/nao-lidas.store';
import { PainelRotas } from '../../core/painel-rotas';
import { EstabelecimentoStore } from '../../core/estabelecimento.store';
import { AssinaturaAvisoComponent } from '../../shared/assinatura-aviso.component';
import { IconComponent, IconeNome } from '../../shared/icon.component';
import { LogoComponent } from '../../shared/logo.component';

interface Aba {
  caminho: (string | number)[];
  rotulo: string;
  icone: IconeNome;
  exato?: boolean;
  /** Só aparece no menu lateral do desktop; no celular a entrada é o cartão em Ajustes. */
  soDesktop?: boolean;
  /** Mostra a pílula de mensagens novas (item "Conversas"). */
  contador?: boolean;
}

/** Prefixo que o shell põe no título: "(N) ", com N de 1 a 99 ou "99+". */
const PREFIXO_TITULO = /^\(\d+\+?\) /;

@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, IconComponent, LogoComponent, AssinaturaAvisoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    /* Pílula de mensagens novas: sobre o ícone no celular, à direita do rótulo no desktop (barra lateral). */
    .tabbar a { position: relative; }
    .pilula {
      position: absolute;
      top: 4px;
      left: 50%;
      margin-left: 12px;
      min-width: 20px;
      height: 20px;
      padding: 0 6px;
      border-radius: 999px;
      background: var(--orange-500);
      color: var(--surface);
      font-size: 0.6875rem;
      font-weight: 700;
      line-height: 20px;
      text-align: center;
      font-variant-numeric: tabular-nums;
      pointer-events: none;
    }
    @media (min-width: 960px) {
      .pilula { top: 50%; left: auto; right: 14px; margin: 0; transform: translateY(-50%); }
      /* Item ativo tem fundo laranja na barra lateral: inverte a pílula para não sumir. */
      .tabbar a.active .pilula { background: var(--surface); color: var(--orange-ink); }
    }
    /* Folga à direita: o botão de tema fica fixo no canto (40 px + margem) e cobriria o botão do aviso. */
    .aviso-som { padding-right: 64px; margin: 8px var(--gutter) 0; display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; font-size: var(--fs-caption); }
    .aviso-som__botao { min-height: var(--tap); }
  `,
  template: `
    <div class="shell" [class.shell--tabbed]="abas().length > 0">
    <div class="app" [class.app--tabbed]="abas().length > 0">
      @if (auth.ehDono() && salao.cadastroConcluido()) { <hh-assinatura-aviso /> }
      @if (auth.ehDono() && alerta.precisaToque()) {
        <div class="banner aviso-som" role="status">
          <span>O som está ligado, mas o navegador precisa de um toque para liberar.</span>
          <button type="button" class="btn aviso-som__botao" (click)="alerta.liberar()">Tocar aqui</button>
        </div>
      }
      <router-outlet />
    </div>
    @if (abas().length) {
      <nav class="tabbar" aria-label="Principal">
        <span class="brand tabbar__marca"><hh-logo [altura]="28" /></span>
        <span class="tabbar__salao">{{ salao.dados()?.nome }}</span>
        @for (aba of abas(); track aba.rotulo) {
          <a [routerLink]="aba.caminho" routerLinkActive="active" [routerLinkActiveOptions]="{ exact: !!aba.exato }" [class.so-desktop]="!!aba.soDesktop" #rla="routerLinkActive" [attr.aria-current]="rla.isActive ? 'page' : null" [attr.aria-label]="aba.contador && naoLidas.total() > 0 ? rotuloContador(naoLidas.total()) : null">
            <hh-icon [nome]="aba.icone" /> {{ aba.rotulo }}
            @if (aba.contador && naoLidas.total() > 0) { <span class="pilula" aria-hidden="true">{{ textoContador(naoLidas.total()) }}</span> }
          </a>
        }
        @if (!auth.ehDono()) {
          <button type="button" (click)="auth.sair()"><hh-icon nome="logout" /> Sair</button>
        }
      </nav>
    }
    </div>
  `,
})
export class ShellComponent {
  protected readonly auth = inject(AuthStore);
  protected readonly salao = inject(EstabelecimentoStore);
  protected readonly rotas = inject(PainelRotas);
  protected readonly naoLidas = inject(NaoLidasStore);
  protected readonly alerta = inject(AlertaSomService);
  private readonly doc = inject(DOCUMENT);

  /** Título e base do último prefixo que pusemos: o título que o app define não é mexido. */
  private baseTitulo: string | null = null;
  private tituloAplicado: string | null = null;

  constructor() {
    effect(() => this.atualizarTitulo(this.naoLidas.total()));
    // O Router troca o título a cada navegação e leva o prefixo junto: põe de volta.
    inject(Router)
      .events.pipe(
        filter((e) => e instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.atualizarTitulo(this.naoLidas.total()));
    // Shell some (logout, troca de conta): não deixa o "(N) " preso no título.
    inject(DestroyRef).onDestroy(() => this.atualizarTitulo(0));
  }

  protected rotuloContador(n: number): string {
    return `Conversas, ${n} ${n === 1 ? 'mensagem nova' : 'mensagens novas'}`;
  }

  protected textoContador(n: number): string {
    return n > 99 ? '99+' : String(n);
  }

  /** "(N) título" quando há mensagens novas; volta ao título original em zero. Não duplica o prefixo. */
  private atualizarTitulo(total: number): void {
    const atual = this.doc.title;
    const aindaNosso = this.tituloAplicado !== null && atual === this.tituloAplicado && this.baseTitulo !== null;
    const base = aindaNosso ? this.baseTitulo! : atual.replace(PREFIXO_TITULO, '');
    if (total > 0) {
      this.tituloAplicado = `(${this.textoContador(total)}) ${base}`;
      this.baseTitulo = base;
      this.doc.title = this.tituloAplicado;
    } else if (aindaNosso) {
      this.doc.title = base;
      this.tituloAplicado = null;
      this.baseTitulo = null;
    }
  }

  protected readonly abas = computed<Aba[]>(() => {
    if (!this.auth.ehDono()) {
      return [
        { caminho: this.rotas.link('agenda'), rotulo: 'Agenda', icone: 'calendar' },
        { caminho: this.rotas.link('meu-perfil'), rotulo: 'Meu perfil', icone: 'person', exato: true },
      ];
    }
    // Durante o passo a passo a navegação some: o caminho é um só.
    if (!this.salao.cadastroConcluido()) return [];
    return [
      { caminho: this.rotas.link(), rotulo: 'Início', icone: 'home', exato: true },
      { caminho: this.rotas.link('agenda'), rotulo: 'Agenda', icone: 'calendar' },
      { caminho: this.rotas.link('conversas'), rotulo: 'Conversas', icone: 'whatsapp', contador: true },
      { caminho: this.rotas.link('bot'), rotulo: 'Assistente', icone: 'bot', soDesktop: true },
      { caminho: this.rotas.link('profissionais'), rotulo: 'Equipe', icone: 'users' },
      { caminho: this.rotas.link('servicos'), rotulo: 'Serviços', icone: 'tag' },
      { caminho: this.rotas.link('configuracoes'), rotulo: 'Ajustes', icone: 'sliders' },
    ];
  });
}
