import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FLUXO_PADRAO, LIMITE_NOS_FLUXO, type Fluxo } from '@hora-h/shared';
import { FluxoListaComponent } from './fluxo-lista.component';

describe('FluxoListaComponent', () => {
  let fixture: ComponentFixture<FluxoListaComponent>;

  function montar(fluxo: Fluxo, erros: string[] = [], selecionado: string | null = null): void {
    TestBed.configureTestingModule({
      imports: [FluxoListaComponent],
      providers: [provideZonelessChangeDetection()],
    });
    fixture = TestBed.createComponent(FluxoListaComponent);
    fixture.componentRef.setInput('fluxo', fluxo);
    fixture.componentRef.setInput('erros', erros);
    fixture.componentRef.setInput('selecionadoId', selecionado);
    fixture.detectChanges();
  }

  const elemento = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const etapas = (): HTMLButtonElement[] => Array.from(elemento().querySelectorAll('button.etapa'));
  const botaoAdicionar = (rotulo: string): HTMLButtonElement =>
    Array.from(elemento().querySelectorAll('.adicionar button')).find((b) => b.textContent?.trim() === rotulo) as HTMLButtonElement;

  it('lista uma etapa por nó, com o início marcado', () => {
    montar(structuredClone(FLUXO_PADRAO));
    expect(etapas().length).toBe(3);
    expect(etapas()[0].textContent).toContain('início');
    expect(etapas()[0].textContent).toContain('Olá! Sou o assistente de agendamento de {salao}.');
  });

  it('tocar numa etapa emite o id dela', () => {
    montar(structuredClone(FLUXO_PADRAO));
    const emitidos: string[] = [];
    fixture.componentInstance.selecionar.subscribe((id) => emitidos.push(id));
    etapas()[1].click();
    expect(emitidos).toEqual(['agendar']);
  });

  it('marca a etapa selecionada com aria-current', () => {
    montar(structuredClone(FLUXO_PADRAO), [], 'meus');
    expect(etapas()[2].getAttribute('aria-current')).toBe('true');
    expect(etapas()[0].getAttribute('aria-current')).toBeNull();
  });

  it('mostra o erro do nó na própria etapa, e não nas outras', () => {
    const erros = ['Nó "meus": texto obrigatório.'];
    montar(structuredClone(FLUXO_PADRAO), erros);
    expect(etapas()[2].classList).toContain('etapa--erro');
    expect(etapas()[2].textContent).toContain('Nó "meus": texto obrigatório.');
    expect(etapas()[0].classList).not.toContain('etapa--erro');
  });

  it('bloco Agendar que já existe fica desligado no "Adicionar"; menu continua livre', () => {
    montar(structuredClone(FLUXO_PADRAO));
    expect(botaoAdicionar('Agendar').disabled).toBeTrue();
    expect(botaoAdicionar('Meus agendamentos').disabled).toBeTrue();
    expect(botaoAdicionar('Menu').disabled).toBeFalse();
    expect(botaoAdicionar('Mensagem').disabled).toBeFalse();
  });

  it('com 30 nós tudo fica desligado e aparece o motivo', () => {
    const f = structuredClone(FLUXO_PADRAO);
    while (f.nos.length < 30) f.nos.push({ id: `m${f.nos.length}`, tipo: 'mensagem', x: 0, y: 0, texto: 'oi', destino: null });
    montar(f);
    expect(botaoAdicionar('Menu').disabled).toBeTrue();
    expect(elemento().textContent).toContain('Limite de 30 etapas atingido.');
  });

  it('botão de adicionar emite o tipo escolhido', () => {
    montar(structuredClone(FLUXO_PADRAO));
    const emitidos: string[] = [];
    fixture.componentInstance.adicionar.subscribe((t) => emitidos.push(t));
    botaoAdicionar('Mensagem').click();
    expect(emitidos).toEqual(['mensagem']);
  });

  it('texto longo vira resumo cortado; texto com quebras de linha vira uma linha', () => {
    const f = structuredClone(FLUXO_PADRAO);
    (f.nos[0] as { texto: string }).texto = `primeira linha\n\n${'x'.repeat(100)}`;
    montar(f);
    const resumo = etapas()[0].querySelector('.etapa__resumo')!.textContent!;
    expect(resumo.startsWith('primeira linha x')).toBeTrue();
    expect(resumo.endsWith('…')).toBeTrue();
    expect(resumo.length).toBeLessThanOrEqual(61);
  });

  describe('atendente', () => {
    function comAtendente(): Fluxo {
      const f = structuredClone(FLUXO_PADRAO);
      f.nos.push({ id: 'at', tipo: 'atendente', x: 0, y: 0, texto: 'Vou chamar alguém.' });
      return f;
    }

    it('a etapa do atendente tem selo "Pede atendente" e o rótulo do tipo', () => {
      montar(comAtendente());
      const etapa = etapas()[3];
      expect(etapa.textContent).toContain('Falar com atendente');
      expect(etapa.querySelector('.selo')?.textContent?.trim()).toBe('Pede atendente');
      expect(etapa.classList).toContain('etapa--atendente');
    });

    it('etapas comuns não têm selo', () => {
      montar(structuredClone(FLUXO_PADRAO));
      expect(elemento().querySelector('.selo')).toBeNull();
    });

    it('"Atendente" fica ligado no fluxo padrão e tocar emite o tipo', () => {
      montar(structuredClone(FLUXO_PADRAO));
      expect(botaoAdicionar('Atendente').disabled).toBeFalse();
      const emitidos: string[] = [];
      fixture.componentInstance.adicionar.subscribe((t) => emitidos.push(t));
      botaoAdicionar('Atendente').click();
      expect(emitidos).toEqual(['atendente']);
    });

    it('com o fluxo cheio aparece só o limite, não o motivo do atendente', () => {
      const f = comAtendente();
      while (f.nos.length < LIMITE_NOS_FLUXO) f.nos.push({ id: `m-${f.nos.length}`, tipo: 'mensagem', x: 0, y: 0, texto: 'x', destino: null });
      montar(f);
      expect(elemento().textContent).toContain('Limite de');
      expect(elemento().textContent).not.toContain('O fluxo já tem um bloco de atendente.');
    });

    it('com atendente no fluxo fica desligado e o motivo aparece na tela', () => {
      montar(comAtendente());
      expect(botaoAdicionar('Atendente').disabled).toBeTrue();
      expect(elemento().textContent).toContain('O fluxo já tem um bloco de atendente.');
    });
  });
});
