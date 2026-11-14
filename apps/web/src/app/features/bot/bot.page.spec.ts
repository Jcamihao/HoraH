import { HttpErrorResponse } from '@angular/common/http';
import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Router, provideRouter } from '@angular/router';
import { FLUXO_PADRAO, type Fluxo, type FluxoBotRespostaDto, type NoFluxo } from '@hora-h/shared';
import { Api } from '../../core/api';
import { BotPage } from './bot.page';
import { FluxoSimuladorComponent } from './fluxo-simulador.component';

const PADRAO_DTO: FluxoBotRespostaDto = { fluxo: FLUXO_PADRAO, temRascunho: false, publicadoEm: null, usandoPadrao: true };

function dto(extra: Partial<FluxoBotRespostaDto>): FluxoBotRespostaDto {
  return { ...PADRAO_DTO, ...extra };
}

/** Finge a largura da janela: `desktop` = ≥960px. Os outros media queries não importam aqui. */
function larguraFalsa(desktop: boolean): (consulta: string) => MediaQueryList {
  return (consulta: string) =>
    ({
      matches: consulta.includes('960px') ? desktop : false,
      media: consulta,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }) as unknown as MediaQueryList;
}

async function drenar(): Promise<void> {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
}

describe('BotPage', () => {
  let fixture: ComponentFixture<BotPage>;
  let api: jasmine.SpyObj<Api>;

  function montar(respostaFluxo: FluxoBotRespostaDto = PADRAO_DTO): void {
    api = jasmine.createSpyObj<Api>('Api', ['get', 'put', 'post']);
    api.get.and.callFake((caminho: string) =>
      Promise.resolve(caminho === '/estabelecimento'
        ? { nome: 'Salão da Ana', slug: 'salao-da-ana', fusoHorario: 'America/Sao_Paulo' }
        : respostaFluxo) as never,
    );
    api.post.and.resolveTo(PADRAO_DTO);
    api.put.and.callFake(((_c: string, corpo: unknown) => Promise.resolve(dto({ fluxo: corpo as Fluxo, temRascunho: true, usandoPadrao: false }))) as never);
    TestBed.configureTestingModule({
      imports: [BotPage],
      providers: [provideZonelessChangeDetection(), provideRouter([]), { provide: Api, useValue: api }],
    });
    fixture = TestBed.createComponent(BotPage);
    fixture.detectChanges();
  }

  async function esperar(): Promise<void> {
    await drenar();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  const elemento = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const botao = (rotulo: string): HTMLButtonElement =>
    Array.from(elemento().querySelectorAll('button')).find((b) => (b.textContent ?? '').trim() === rotulo) as HTMLButtonElement;
  const estado = (): string => elemento().querySelector('.estado')?.textContent?.trim() ?? '';

  // Celular por padrão: os testes da lista não dependem da largura real do navegador de teste.
  beforeEach(() => {
    spyOn(window, 'matchMedia').and.callFake(larguraFalsa(false));
  });

  it('celular (<960px): mostra a lista de etapas e não o canvas', async () => {
    montar();
    await esperar();
    expect(elemento().querySelector('app-fluxo-lista')).toBeTruthy();
    expect(elemento().querySelector('app-fluxo-canvas')).toBeNull();
  });

  it('desktop (≥960px): mostra o canvas no lugar da lista, com painel e simulador', async () => {
    (window.matchMedia as jasmine.Spy).and.callFake(larguraFalsa(true));
    montar();
    await esperar();
    expect(elemento().querySelector('app-fluxo-canvas')).toBeTruthy();
    expect(elemento().querySelector('app-fluxo-lista')).toBeNull();
    expect(elemento().querySelector('app-fluxo-simulador')).toBeTruthy();
    expect(elemento().querySelector('.col--painel')).toBeTruthy();
  });

  it('desktop: selecionar um nó no canvas abre o painel', async () => {
    (window.matchMedia as jasmine.Spy).and.callFake(larguraFalsa(true));
    montar();
    await esperar();
    fixture.componentInstance['selecionar']('meus');
    fixture.detectChanges();
    expect(elemento().querySelector('.col--painel')!.classList).toContain('col--aberto');
    expect(elemento().querySelector('#painel-texto')).toBeNull();
  });

  it('ao abrir carrega o fluxo do servidor', async () => {
    montar();
    await esperar();
    expect(api.get).toHaveBeenCalledWith('/bot/fluxo');
    expect(elemento().textContent).toContain('Assistente virtual');
  });

  it('estado visível: padrão quando nunca foi editado', async () => {
    montar();
    await esperar();
    expect(estado()).toBe('Padrão (ainda não editado)');
  });

  it('estado visível: rascunho quando há alteração não publicada', async () => {
    montar(dto({ temRascunho: true, usandoPadrao: false }));
    await esperar();
    expect(estado()).toBe('Rascunho não publicado');
  });

  it('estado visível: data da publicação no fuso do salão', async () => {
    montar(dto({ usandoPadrao: false, publicadoEm: '2026-11-14T15:05:00.000Z' }));
    await esperar();
    expect(estado()).toBe('Publicado em 14/11 12:05');
  });

  it('publicar fica desligado com o primeiro motivo ao lado do botão', async () => {
    montar();
    await esperar();
    const invalido = structuredClone(FLUXO_PADRAO);
    (invalido.nos[0] as { opcoes: unknown[] }).opcoes = [];
    fixture.componentInstance['servico'].fluxo.set(invalido);
    fixture.detectChanges();
    expect(botao('Publicar').disabled).toBeTrue();
    expect(elemento().querySelector('.motivo')?.textContent).toContain('1 a 9 opções');
  });

  it('publicar sem erro chama a rota de publicar', async () => {
    montar(dto({ temRascunho: true, usandoPadrao: false }));
    await esperar();
    botao('Publicar').click();
    await esperar();
    expect(api.post).toHaveBeenCalledWith('/bot/fluxo/publicar');
  });

  it('descartar pede confirmação antes de chamar a API', async () => {
    montar(dto({ temRascunho: true, usandoPadrao: false }));
    await esperar();
    botao('Descartar alterações').click();
    fixture.detectChanges();
    expect(elemento().querySelector('[role="alertdialog"]')).toBeTruthy();
    expect(api.post).not.toHaveBeenCalled();
    botao('Cancelar').click();
    fixture.detectChanges();
    expect(elemento().querySelector('[role="alertdialog"]')).toBeNull();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('confirmar descartar chama a rota de descartar', async () => {
    montar(dto({ temRascunho: true, usandoPadrao: false }));
    await esperar();
    botao('Descartar alterações').click();
    fixture.detectChanges();
    botao('Sim, descartar').click();
    await esperar();
    expect(api.post).toHaveBeenCalledWith('/bot/fluxo/descartar');
  });

  it('voltar ao padrão pede confirmação e depois chama a rota do padrão', async () => {
    montar(dto({ usandoPadrao: false, publicadoEm: '2026-11-14T15:05:00.000Z' }));
    await esperar();
    botao('Voltar ao padrão').click();
    fixture.detectChanges();
    expect(api.post).not.toHaveBeenCalled();
    botao('Sim, voltar ao padrão').click();
    await esperar();
    expect(api.post).toHaveBeenCalledWith('/bot/fluxo/padrao');
  });

  it('assinatura restrita (402): mostra o motivo e desliga os botões que gravam', async () => {
    montar(dto({ temRascunho: true, usandoPadrao: false }));
    await esperar();
    api.post.and.rejectWith(new HttpErrorResponse({ status: 402, error: {} }));
    fixture.componentInstance['servico'].restrito.set(true);
    fixture.detectChanges();
    expect(elemento().textContent).toContain('assinatura está restrita');
    expect(botao('Publicar').disabled).toBeTrue();
    expect(botao('Salvar rascunho').disabled).toBeTrue();
    expect(botao('Voltar ao padrão').disabled).toBeTrue();
  });

  it('erro 400 do servidor aparece em alerta', async () => {
    montar();
    await esperar();
    api.put.and.rejectWith(new HttpErrorResponse({ status: 400, error: { message: ['O fluxo pode ter no máximo 30 nós.'] } }));
    fixture.componentInstance['servico'].alterar(structuredClone(FLUXO_PADRAO));
    await fixture.componentInstance['servico'].salvar();
    fixture.detectChanges();
    expect(elemento().querySelector('[role="alert"]')?.textContent).toContain('no máximo 30 nós');
  });

  it('adicionar um menu seleciona o novo nó e abre o painel', async () => {
    montar();
    await esperar();
    const lista = elemento().querySelector('app-fluxo-lista')!;
    Array.from(lista.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Menu')!.click();
    fixture.detectChanges();
    expect(fixture.componentInstance['servico'].fluxo().nos.length).toBe(4);
    // O que vai no PUT tem de passar na validação (o servidor recusa campo de tela): nada de estado de UI no fluxo.
    expect(fixture.componentInstance['servico'].erros()).toEqual([]);
    expect(Object.keys(fixture.componentInstance['servico'].fluxo()).sort()).toEqual(['inicio', 'nos', 'versao']);
    expect(elemento().querySelector('.col--painel')!.classList).toContain('col--aberto');
    expect(elemento().querySelector('#painel-texto')).toBeTruthy();
  });

  it('o simulador roda com o fluxo atual e não chama a API', async () => {
    montar();
    await esperar();
    // Em janela estreita o simulador começa recolhido: abre para ver a conversa.
    const simulador = fixture.debugElement.query(By.directive(FluxoSimuladorComponent)).componentInstance as FluxoSimuladorComponent;
    simulador.aberto.set(true);
    fixture.detectChanges();
    expect(elemento().querySelector('[role="log"]')?.textContent).toContain('1) Agendar');
    expect(api.put).not.toHaveBeenCalled();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('guarda de saída: sem nada pendente deixa sair', async () => {
    montar();
    await esperar();
    expect(await fixture.componentInstance.podeSair('/x')).toBeTrue();
  });

  it('guarda de saída: com erro de validação segura a saída e oferece sair sem salvar', async () => {
    montar();
    await esperar();
    const page = fixture.componentInstance;
    const invalido = structuredClone(FLUXO_PADRAO);
    (invalido.nos[0] as Extract<NoFluxo, { tipo: 'menu' }>).texto = '';
    page['servico'].alterar(invalido);
    expect(await page.podeSair('/outra')).toBeFalse();
    fixture.detectChanges();
    expect(elemento().textContent).toContain('Sair sem salvar');
  });
});

describe('BotPage: sair sem salvar', () => {
  it('sair sem salvar não deixa o envio agendado acontecer depois', async () => {
    jasmine.clock().install();
    try {
      const api = jasmine.createSpyObj<Api>('Api', ['get', 'put', 'post']);
      api.get.and.callFake((caminho: string) =>
        Promise.resolve(caminho === '/estabelecimento' ? { nome: 'Salão', slug: 's', fusoHorario: 'America/Sao_Paulo' } : PADRAO_DTO) as never,
      );
      TestBed.configureTestingModule({
        imports: [BotPage],
        providers: [provideZonelessChangeDetection(), provideRouter([]), { provide: Api, useValue: api }],
      });
      const navegar = spyOn(TestBed.inject(Router), 'navigateByUrl').and.resolveTo(true);
      const fixture = TestBed.createComponent(BotPage);
      fixture.detectChanges();
      await drenar();
      fixture.detectChanges();
      const page = fixture.componentInstance;
      const invalido = structuredClone(FLUXO_PADRAO);
      (invalido.nos[0] as Extract<NoFluxo, { tipo: 'menu' }>).texto = '';
      page['servico'].alterar(invalido);
      expect(await page.podeSair('/outra')).toBeFalse();
      fixture.detectChanges();
      const sair = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Sair sem salvar')!;
      sair.click();
      expect(navegar).toHaveBeenCalledWith('/outra');
      expect(await page.podeSair('/outra')).toBeTrue();
      jasmine.clock().tick(5000);
      await drenar();
      expect(api.put).not.toHaveBeenCalled();
      expect(page['servico'].sujo()).toBeFalse();
    } finally {
      jasmine.clock().uninstall();
    }
  });
});
