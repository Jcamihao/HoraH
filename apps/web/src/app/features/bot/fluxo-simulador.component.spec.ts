import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FLUXO_PADRAO, type Fluxo, type NoFluxo } from '@hora-h/shared';
import { Api } from '../../core/api';
import { FluxoSimuladorComponent } from './fluxo-simulador.component';

describe('FluxoSimuladorComponent', () => {
  let fixture: ComponentFixture<FluxoSimuladorComponent>;
  let api: jasmine.SpyObj<Api>;

  function montar(fluxo: Fluxo = structuredClone(FLUXO_PADRAO)): void {
    api = jasmine.createSpyObj<Api>('Api', ['get', 'put', 'post']);
    TestBed.configureTestingModule({
      imports: [FluxoSimuladorComponent],
      providers: [provideZonelessChangeDetection(), { provide: Api, useValue: api }],
    });
    fixture = TestBed.createComponent(FluxoSimuladorComponent);
    fixture.componentRef.setInput('fluxo', fluxo);
    fixture.componentRef.setInput('salao', 'Salão da Ana');
    fixture.componentInstance.aberto.set(true);
    fixture.detectChanges();
  }

  const elemento = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const baloes = (): string[] => Array.from(elemento().querySelectorAll('.balao__texto')).map((b) => b.textContent ?? '');
  const campo = (): HTMLInputElement => elemento().querySelector('input') as HTMLInputElement;
  const botao = (rotulo: string): HTMLButtonElement =>
    Array.from(elemento().querySelectorAll('button')).find((b) => (b.textContent ?? '').includes(rotulo)) as HTMLButtonElement;

  function enviar(texto: string): void {
    campo().value = texto;
    campo().dispatchEvent(new Event('input'));
    fixture.detectChanges();
    elemento().querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    fixture.detectChanges();
  }

  it('começa com o menu inicial e não chama a API', () => {
    montar();
    expect(baloes().length).toBe(1);
    expect(baloes()[0]).toContain('1) Agendar');
    expect(api.get).not.toHaveBeenCalled();
    expect(api.post).not.toHaveBeenCalled();
    expect(api.put).not.toHaveBeenCalled();
  });

  it('o log avisa leitores de tela (aria-live)', () => {
    montar();
    expect(elemento().querySelector('[role="log"]')!.getAttribute('aria-live')).toBe('polite');
  });

  it('enviar põe o balão do cliente e a resposta do bot, e limpa o campo', () => {
    montar();
    enviar('2');
    expect(baloes().length).toBe(3);
    expect(baloes()[1]).toBe('2');
    expect(baloes()[2]).toContain('[bloco de meus agendamentos');
    expect(campo().value).toBe('');
  });

  it('número inválido responde "Não entendi." com o menu de novo', () => {
    montar();
    enviar('7');
    expect(baloes()[2].startsWith('Não entendi.')).toBeTrue();
  });

  it('entrada só com espaço não envia e o botão fica desligado', () => {
    montar();
    campo().value = '   ';
    campo().dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(botao('Enviar').disabled).toBeTrue();
    enviar('   ');
    expect(baloes().length).toBe(1);
  });

  it('usa o fluxo atual: uma edição feita depois do início já aparece na conversa', () => {
    montar();
    const novo = structuredClone(FLUXO_PADRAO);
    (novo.nos[0] as { texto: string }).texto = 'Texto novo';
    fixture.componentRef.setInput('fluxo', novo);
    fixture.detectChanges();
    enviar('3');
    expect(baloes()[2]).toContain('Não entendi.');
    expect(baloes()[2]).toContain('Texto novo');
  });

  it('Recomeçar apaga a conversa e volta ao menu inicial', () => {
    montar();
    enviar('1');
    botao('Recomeçar').click();
    fixture.detectChanges();
    expect(baloes().length).toBe(1);
    expect(baloes()[0]).toContain('Olá!');
  });

  it('Recolher esconde a conversa e avisa o estado no botão', () => {
    montar();
    botao('Recolher conversa').click();
    fixture.detectChanges();
    expect(elemento().querySelector('[role="log"]')).toBeNull();
    expect(botao('Mostrar conversa').getAttribute('aria-expanded')).toBe('false');
  });

  it('mensagem livre no fluxo aparece como texto puro, sem HTML', () => {
    const f = structuredClone(FLUXO_PADRAO);
    f.nos.push({ id: 'msg', tipo: 'mensagem', x: 0, y: 0, texto: '<b>oi</b>', destino: null });
    (f.nos[0] as Extract<NoFluxo, { tipo: 'menu' }>).opcoes.push({ rotulo: 'Oi', destino: 'msg' });
    montar(f);
    enviar('3');
    expect(baloes()[2]).toContain('<b>oi</b>');
    expect(elemento().querySelector('b')).toBeNull();
  });

  describe('atendente', () => {
    function comAtendente(): Fluxo {
      const f = structuredClone(FLUXO_PADRAO);
      (f.nos[0] as Extract<NoFluxo, { tipo: 'menu' }>).opcoes.push({ rotulo: 'Falar com alguém', destino: 'at' });
      f.nos.push({ id: 'at', tipo: 'atendente', x: 0, y: 0, texto: 'Vou chamar alguém do {salao}.' });
      return f;
    }
    const aviso = (): HTMLElement | null => elemento().querySelector('.calado');

    it('mostra o texto do atendente e a linha de silêncio, e não mostra mais menu', () => {
      montar(comAtendente());
      enviar('3');
      expect(baloes()[2]).toContain('Vou chamar alguém do Salão da Ana.');
      expect(baloes()[2]).toContain('[atendente: o bot fica calado e a equipe é avisada]');
      expect(baloes()[2]).not.toContain('1) Agendar');
    });

    it('avisa que o bot está calado; mensagem seguinte não tem resposta', () => {
      montar(comAtendente());
      enviar('3');
      expect(aviso()).not.toBeNull();
      enviar('1');
      expect(baloes().length).toBe(4);
      expect(baloes()[3]).toBe('1');
    });

    it('Recomeçar do aviso tira o silêncio e volta ao menu', () => {
      montar(comAtendente());
      enviar('3');
      aviso()!.querySelector('button')!.click();
      fixture.detectChanges();
      expect(aviso()).toBeNull();
      expect(baloes().length).toBe(1);
      expect(baloes()[0]).toContain('1) Agendar');
    });

    it('sem atendente no caminho, nenhum aviso de silêncio', () => {
      montar(structuredClone(FLUXO_PADRAO));
      enviar('1');
      expect(aviso()).toBeNull();
    });
  });
});
