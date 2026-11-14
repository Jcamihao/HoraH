import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { ConversaResumoDto } from '@hora-h/shared';
import { Api } from '../../core/api';
import { ConversasPage } from './conversas.page';

const AGORA = new Date().toISOString();

const CONVERSAS: ConversaResumoDto[] = [
  { telefone: '5511999998888', nome: 'Ana Souza', ultimaMensagem: 'Pode ser às 15h?', ultimaEm: AGORA, ultimaDirecao: 'RECEBIDA', humanoAtivo: true, naoLidas: 0, atendentePendente: false },
  { telefone: '5511977776666', nome: null, ultimaMensagem: 'Oi', ultimaEm: AGORA, ultimaDirecao: 'ENVIADA', humanoAtivo: false, naoLidas: 0, atendentePendente: false },
];

describe('ConversasPage', () => {
  let fixture: ComponentFixture<ConversasPage>;

  async function esperar(): Promise<void> {
    await new Promise((r) => setTimeout(r));
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  function texto(): string {
    return (fixture.nativeElement as HTMLElement).textContent ?? '';
  }

  beforeEach(async () => {
    const api = jasmine.createSpyObj<Api>('Api', ['get', 'post']);
    api.get.and.callFake(((caminho: string) =>
      Promise.resolve(caminho === '/estabelecimento' ? { fusoHorario: 'America/Sao_Paulo' } : CONVERSAS)) as never);

    TestBed.configureTestingModule({
      imports: [ConversasPage],
      providers: [provideZonelessChangeDetection(), provideRouter([]), { provide: Api, useValue: api }],
    });
    fixture = TestBed.createComponent(ConversasPage);
    fixture.detectChanges();
    await esperar();
  });

  it('lista as conversas com o nome ou o telefone e mostra o selo "Você está atendendo"', () => {
    expect(texto()).toContain('Ana Souza');
    expect(texto()).toContain('(11) 97777-6666');
    expect(texto()).toContain('Pode ser às 15h?');
    expect(texto()).toContain('Você está atendendo');

    const selos = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('.badge--ok'));
    expect(selos.length).toBe(1);
  });

  it('mostra o estado vazio quando não há conversas', async () => {
    TestBed.resetTestingModule();
    const api = jasmine.createSpyObj<Api>('Api', ['get']);
    api.get.and.callFake(((caminho: string) =>
      Promise.resolve(caminho === '/estabelecimento' ? { fusoHorario: 'America/Sao_Paulo' } : [])) as never);
    TestBed.configureTestingModule({
      imports: [ConversasPage],
      providers: [provideZonelessChangeDetection(), provideRouter([]), { provide: Api, useValue: api }],
    });
    fixture = TestBed.createComponent(ConversasPage);
    fixture.detectChanges();
    await esperar();

    expect(texto()).toContain('Nenhuma conversa ainda');
  });
});
