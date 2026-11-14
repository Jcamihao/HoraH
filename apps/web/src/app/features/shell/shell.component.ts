import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthStore } from '../../core/auth.store';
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
}

@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, IconComponent, LogoComponent, AssinaturaAvisoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="shell" [class.shell--tabbed]="abas().length > 0">
    <div class="app" [class.app--tabbed]="abas().length > 0">
      @if (auth.ehDono() && salao.cadastroConcluido()) { <hh-assinatura-aviso /> }
      <router-outlet />
    </div>
    @if (abas().length) {
      <nav class="tabbar" aria-label="Principal">
        <span class="brand tabbar__marca"><hh-logo [altura]="28" /></span>
        <span class="tabbar__salao">{{ salao.dados()?.nome }}</span>
        @for (aba of abas(); track aba.rotulo) {
          <a [routerLink]="aba.caminho" routerLinkActive="active" [routerLinkActiveOptions]="{ exact: !!aba.exato }" [class.so-desktop]="!!aba.soDesktop" #rla="routerLinkActive" [attr.aria-current]="rla.isActive ? 'page' : null">
            <hh-icon [nome]="aba.icone" /> {{ aba.rotulo }}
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
      { caminho: this.rotas.link('conversas'), rotulo: 'Conversas', icone: 'whatsapp' },
      { caminho: this.rotas.link('bot'), rotulo: 'Assistente', icone: 'bot', soDesktop: true },
      { caminho: this.rotas.link('profissionais'), rotulo: 'Equipe', icone: 'users' },
      { caminho: this.rotas.link('servicos'), rotulo: 'Serviços', icone: 'tag' },
      { caminho: this.rotas.link('configuracoes'), rotulo: 'Ajustes', icone: 'sliders' },
    ];
  });
}
