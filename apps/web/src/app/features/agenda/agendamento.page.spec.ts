import { HttpErrorResponse } from '@angular/common/http';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { AgendamentoDto } from '@hora-h/shared';
import { Api } from '../../core/api';
import { AuthStore } from '../../core/auth.store';
import { AgendamentoPage } from './agendamento.page';

const AGORA = Date.now();
const EM_2_HORAS = new Date(AGORA + 2 * 3600_000).toISOString();
const HA_2_HORAS = new Date(AGORA - 2 * 3600_000).toISOString();

function agendamento(inicio: string, status: AgendamentoDto['status'] = 'AGENDADO'): AgendamentoDto {
  return {
    id: 'ag1',
    inicio,
    fim: inicio,
    duracaoMin: 30,
    precoCentavos: 5000,
    status,
    confirmacao: 'PENDENTE',
    origem: 'PAINEL',
    lembreteEntregue: false,
    cliente: { nome: 'Ana Souza', whatsapp: '5511999998888' },
    servico: { nome: 'Corte' },
    profissional: { nome: 'Bia' },
  } as unknown as AgendamentoDto;
}

describe('AgendamentoPage: enviar lembrete agora', () => {
  let fixture: ComponentFixture<AgendamentoPage>;
  let api: jasmine.SpyObj<Api>;

  async function montar(ag: AgendamentoDto): Promise<void> {
    api = jasmine.createSpyObj<Api>('Api', ['get', 'post', 'patch']);
    // Api.get é genérico; o spy devolve o dado certo por caminho (cast para o tipo genérico).
    api.get.and.callFake(((caminho: string) =>
      Promise.resolve(caminho === '/estabelecimento' ? { fusoHorario: 'America/Sao_Paulo' } : ag)) as never);
    api.post.and.resolveTo({ enfileirado: true });

    TestBed.configureTestingModule({
      imports: [AgendamentoPage],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        { provide: Api, useValue: api },
        { provide: AuthStore, useValue: { ehDono: signal(false) } },
      ],
    });
    fixture = TestBed.createComponent(AgendamentoPage);
    fixture.componentRef.setInput('id', 'ag1');
    fixture.detectChanges();
    await esperar();
  }

  async function esperar(): Promise<void> {
    await new Promise((r) => setTimeout(r));
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  function botaoLembrete(): HTMLButtonElement | null {
    const botoes = Array.from(fixture.nativeElement.querySelectorAll('button')) as HTMLButtonElement[];
    return botoes.find((b) => b.textContent?.includes('Enviar lembrete agora')) ?? null;
  }

  function texto(): string {
    return (fixture.nativeElement as HTMLElement).textContent ?? '';
  }

  it('mostra o botão em agendamento futuro e envia o POST da rota manual', async () => {
    await montar(agendamento(EM_2_HORAS));

    const botao = botaoLembrete();
    expect(botao).not.toBeNull();
    expect(texto()).toContain('O lembrete sai na hora pelo WhatsApp do salão.');

    botao!.click();
    await esperar();

    expect(api.post).toHaveBeenCalledOnceWith('/agenda/agendamentos/ag1/lembrete', {});
    expect(texto()).toContain('Lembrete enviado pelo WhatsApp.');
  });

  it('não mostra o botão quando o horário já começou', async () => {
    await montar(agendamento(HA_2_HORAS));
    expect(botaoLembrete()).toBeNull();
  });

  it('não mostra o botão quando o agendamento está cancelado', async () => {
    await montar(agendamento(EM_2_HORAS, 'CANCELADO'));
    expect(botaoLembrete()).toBeNull();
  });

  it('mostra a mensagem da API quando o envio falha', async () => {
    await montar(agendamento(EM_2_HORAS));
    api.post.and.rejectWith(
      new HttpErrorResponse({
        status: 409,
        error: { message: 'O WhatsApp do salão não está conectado.', statusCode: 409 },
      }),
    );

    botaoLembrete()!.click();
    await esperar();

    expect(texto()).toContain('O WhatsApp do salão não está conectado.');
    expect(texto()).not.toContain('Lembrete enviado pelo WhatsApp.');
  });
});
