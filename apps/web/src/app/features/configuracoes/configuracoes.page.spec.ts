import { provideZonelessChangeDetection, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { EstabelecimentoDto } from '@hora-h/shared';
import { Api } from '../../core/api';
import { AlertaSomService, FABRICA_AUDIO } from '../../core/alerta-som.service';
import { AuthStore } from '../../core/auth.store';
import { ConfiguracoesPage } from './configuracoes.page';

const SALAO = {
  id: 's1',
  nome: 'Salão da Ana',
  slug: 'salao-da-ana',
  fusoHorario: 'America/Sao_Paulo',
  antecedenciaMinMin: 60,
  prazoCancelamentoMin: 120,
  emailAgendamentos: true,
} as unknown as EstabelecimentoDto;

describe('ConfiguracoesPage (aviso sonoro)', () => {
  let fixture: ComponentFixture<ConfiguracoesPage>;

  async function montar(): Promise<void> {
    const api = jasmine.createSpyObj<Api>('Api', ['get', 'patch', 'put', 'post']);
    api.get.and.callFake(((caminho: string) => Promise.resolve(caminho === '/estabelecimento/horarios' ? [] : SALAO)) as never);
    TestBed.configureTestingModule({
      imports: [ConfiguracoesPage],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        { provide: Api, useValue: api },
        { provide: AuthStore, useValue: { usuario: signal(null), sair: () => undefined } },
        { provide: FABRICA_AUDIO, useValue: () => ({ state: 'running', resume: () => Promise.resolve(), currentTime: 0, destination: {} }) },
      ],
    });
    fixture = TestBed.createComponent(ConfiguracoesPage);
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r));
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  function botao(texto: string): HTMLButtonElement {
    return Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('button')).find((b) => b.textContent?.trim() === texto) as HTMLButtonElement;
  }

  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('o controle segmentado grava o modo escolhido no aparelho', async () => {
    await montar();
    botao('Só quando pedir atendente').click();
    fixture.detectChanges();
    expect(localStorage.getItem('hh_aviso_sonoro')).toBe('pedido');
    expect(botao('Só quando pedir atendente').getAttribute('aria-checked')).toBe('true');
    expect(botao('Em toda mensagem').getAttribute('aria-checked')).toBe('false');
  });

  it('"Testar som" chama o serviço de alerta', async () => {
    await montar();
    const alerta = TestBed.inject(AlertaSomService);
    spyOn(alerta, 'testar');
    botao('Testar som').click();
    expect(alerta.testar).toHaveBeenCalled();
  });
  it('setas movem a escolha com volta, o foco e a ordem do Tab (só o marcado é tabulável)', async () => {
    await montar();
    const radio = (t: string) => botao(t);
    expect(radio('Desligado').getAttribute('tabindex')).toBe('0');
    expect(radio('Em toda mensagem').getAttribute('tabindex')).toBe('-1');
    radio('Desligado').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }));
    fixture.detectChanges();
    expect(localStorage.getItem('hh_aviso_sonoro')).toBe('todas');
    await Promise.resolve();
    expect(document.activeElement).toBe(radio('Em toda mensagem'));
    expect(radio('Em toda mensagem').getAttribute('tabindex')).toBe('0');
    radio('Em toda mensagem').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    fixture.detectChanges();
    expect(localStorage.getItem('hh_aviso_sonoro')).toBe('desligado');
  });
});
