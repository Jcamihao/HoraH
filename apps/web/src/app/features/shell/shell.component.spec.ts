import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import type { EstabelecimentoDto } from '@hora-h/shared';
import { AuthStore } from '../../core/auth.store';
import { EstabelecimentoStore } from '../../core/estabelecimento.store';
import { ShellComponent } from './shell.component';

describe('ShellComponent (abas do painel)', () => {
  let fixture: ComponentFixture<ShellComponent>;

  beforeEach(async () => {
    const dados = signal({ slug: 'salao-da-ana', nome: 'Salão da Ana' } as unknown as EstabelecimentoDto);
    await TestBed.configureTestingModule({
      imports: [ShellComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        {
          provide: AuthStore,
          useValue: { ehDono: signal(true), logado: signal(true), usuario: signal({ papel: 'DONO' }), sair: () => undefined },
        },
        {
          provide: EstabelecimentoStore,
          useValue: { dados, cadastroConcluido: signal(true), restrito: signal(false), carregar: async () => dados() },
        },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(ShellComponent);
    fixture.detectChanges();
  });

  it('link "Agenda" aponta para /<slug>/painel/agenda', () => {
    const agenda = [...fixture.nativeElement.querySelectorAll('a')].find((a: HTMLAnchorElement) => a.textContent?.includes('Agenda')) as HTMLAnchorElement;
    expect(agenda.getAttribute('href')).toBe('/salao-da-ana/painel/agenda');
  });

  it('link "Assistente" aponta para /<slug>/painel/bot e é só do desktop (some na barra do celular)', () => {
    const assistente = [...fixture.nativeElement.querySelectorAll('a')].find((a: HTMLAnchorElement) => a.textContent?.includes('Assistente')) as HTMLAnchorElement;
    expect(assistente.getAttribute('href')).toBe('/salao-da-ana/painel/bot');
    expect(assistente.classList).toContain('so-desktop');
  });

  it('a ordem do menu põe "Assistente" entre "Conversas" e "Equipe"', () => {
    const rotulos = [...fixture.nativeElement.querySelectorAll('a')].map((a: HTMLAnchorElement) => a.textContent?.trim());
    const i = rotulos.findIndex((t: string) => t.includes('Assistente'));
    expect(rotulos[i - 1]).toContain('Conversas');
    expect(rotulos[i + 1]).toContain('Equipe');
  });

  it('link "Início" aponta para /<slug>/painel', () => {
    const inicio = [...fixture.nativeElement.querySelectorAll('a')].find((a: HTMLAnchorElement) => a.textContent?.includes('Início')) as HTMLAnchorElement;
    expect(inicio.getAttribute('href')).toBe('/salao-da-ana/painel');
  });
});
