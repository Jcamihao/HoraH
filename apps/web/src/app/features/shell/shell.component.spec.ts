import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import type { EstabelecimentoDto } from '@hora-h/shared';
import { AlertaSomService } from '../../core/alerta-som.service';
import { AuthStore } from '../../core/auth.store';
import { EstabelecimentoStore } from '../../core/estabelecimento.store';
import { NaoLidasStore } from '../../core/nao-lidas.store';
import { ShellComponent } from './shell.component';

describe('ShellComponent (abas do painel)', () => {
  let fixture: ComponentFixture<ShellComponent>;
  let total: ReturnType<typeof signal<number>>;
  let precisaToque: ReturnType<typeof signal<boolean>>;
  let liberar: jasmine.Spy;
  const tituloOriginal = document.title;

  beforeEach(async () => {
    total = signal(0);
    precisaToque = signal(false);
    liberar = jasmine.createSpy('liberar');
    document.title = 'Hora H';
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
        { provide: NaoLidasStore, useValue: { total } },
        { provide: AlertaSomService, useValue: { precisaToque, liberar, modo: signal('desligado') } },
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

  afterEach(() => {
    document.title = tituloOriginal;
  });

  function linkConversas(): HTMLAnchorElement {
    return [...fixture.nativeElement.querySelectorAll('a')].find((a: HTMLAnchorElement) => a.textContent?.includes('Conversas')) as HTMLAnchorElement;
  }

  function pilula(): HTMLElement | null {
    return linkConversas().querySelector('.pilula');
  }

  it('pílula com o total; some em zero', () => {
    expect(pilula()).toBeNull();
    expect(linkConversas().getAttribute('aria-label')).toBeNull();
    total.set(5);
    fixture.detectChanges();
    expect(pilula()?.textContent?.trim()).toBe('5');
  });

  it('mostra "99+" acima de 99', () => {
    total.set(120);
    fixture.detectChanges();
    expect(pilula()?.textContent?.trim()).toBe('99+');
  });

  it('aria-label no plural e no singular', () => {
    total.set(5);
    fixture.detectChanges();
    expect(linkConversas().getAttribute('aria-label')).toBe('Conversas, 5 mensagens novas');
    total.set(1);
    fixture.detectChanges();
    expect(linkConversas().getAttribute('aria-label')).toBe('Conversas, 1 mensagem nova');
  });

  it('põe "(N) " no título e restaura o original em zero, sem duplicar o prefixo', () => {
    total.set(5);
    fixture.detectChanges();
    expect(document.title).toBe('(5) Hora H');
    total.set(3);
    fixture.detectChanges();
    expect(document.title).toBe('(3) Hora H');
    total.set(0);
    fixture.detectChanges();
    expect(document.title).toBe('Hora H');
  });

  it('não mexe em título que o app definiu enquanto não há mensagens novas', () => {
    document.title = 'Agende no Salão';
    total.set(2);
    fixture.detectChanges();
    expect(document.title).toBe('(2) Agende no Salão');
  });

  it('aviso de áudio bloqueado aparece com o som ligado e o botão chama liberar()', () => {
    precisaToque.set(true);
    fixture.detectChanges();
    const aviso = fixture.nativeElement.querySelector('.aviso-som') as HTMLElement;
    expect(aviso.textContent).toContain('O som está ligado, mas o navegador precisa de um toque para liberar.');
    const botao = aviso.querySelector('button') as HTMLButtonElement;
    expect(botao.textContent).toContain('Tocar aqui');
    botao.click();
    expect(liberar).toHaveBeenCalled();
  });

  it('sem precisar de toque, o aviso não aparece', () => {
    expect(fixture.nativeElement.querySelector('.aviso-som')).toBeNull();
  });
  it('restaura o título ao destruir o shell (logout)', () => {
    total.set(4);
    fixture.detectChanges();
    expect(document.title).toBe('(4) Hora H');
    fixture.destroy();
    expect(document.title).toBe('Hora H');
  });

  it('o prefixo volta quando o Router troca o título numa navegação', async () => {
    total.set(4);
    fixture.detectChanges();
    document.title = 'Agenda'; // o Router/Title do app define o título da nova rota
    await TestBed.inject(Router).navigateByUrl('/');
    expect(document.title).toBe('(4) Agenda');
  });
});
