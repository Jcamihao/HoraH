import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FluxoFraseComponent } from './fluxo-frase.component';

describe('FluxoFraseComponent', () => {
  let fixture: ComponentFixture<FluxoFraseComponent>;
  let abriu: number;
  let fechou: number;
  let alterou: string[];
  let restaurou: number;

  function montar(props: { texto?: string; padrao?: string; vazio?: string; aberta?: boolean } = {}): void {
    TestBed.configureTestingModule({ imports: [FluxoFraseComponent], providers: [provideZonelessChangeDetection()] });
    fixture = TestBed.createComponent(FluxoFraseComponent);
    abriu = 0;
    fechou = 0;
    alterou = [];
    restaurou = 0;
    const c = fixture.componentInstance;
    c.abrir.subscribe(() => abriu++);
    c.fechar.subscribe(() => fechou++);
    c.alterar.subscribe((v) => alterou.push(v));
    c.restaurar.subscribe(() => restaurou++);
    fixture.componentRef.setInput('id', 'perguntaDia');
    fixture.componentRef.setInput('titulo', 'Pergunta do dia');
    fixture.componentRef.setInput('texto', props.texto ?? '');
    fixture.componentRef.setInput('padrao', props.padrao ?? 'Qual dia?');
    fixture.componentRef.setInput('vazio', props.vazio ?? '');
    fixture.componentRef.setInput('aberta', props.aberta ?? false);
    fixture.detectChanges();
  }

  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const balao = (): HTMLButtonElement => el().querySelector('button.balao') as HTMLButtonElement;

  it('mostra o padrão quando não há texto próprio, sem marca de alterada', () => {
    montar();
    expect(el().querySelector('.balao__texto')!.textContent).toContain('Qual dia?');
    expect(el().querySelector('.frase__estado')).toBeNull();
    expect(el().textContent).not.toContain('alterada');
  });

  it('texto próprio aparece com ponto e a palavra "alterada"', () => {
    montar({ texto: 'Que dia?' });
    expect(el().querySelector('.balao__texto')!.textContent).toContain('Que dia?');
    expect(el().querySelector('.ponto')).toBeTruthy();
    expect(el().textContent).toContain('alterada');
    expect(balao().getAttribute('aria-describedby')).toBe(el().querySelector('.frase__estado')!.id);
  });

  it('texto igual ao padrão não é alterada', () => {
    montar({ texto: 'Qual dia?' });
    expect(el().querySelector('.ponto')).toBeNull();
    expect(el().textContent).not.toContain('alterada');
  });

  it('sem texto nem padrão mostra o rótulo de vazio', () => {
    montar({ padrao: '', vazio: 'Vazio: não envia nada extra' });
    expect(el().querySelector('.balao__texto')!.textContent).toContain('Vazio: não envia nada extra');
  });

  it('balão é um button com aria-expanded e aria-controls; tocar emite abrir', () => {
    montar();
    expect(balao().getAttribute('aria-expanded')).toBe('false');
    expect(balao().getAttribute('aria-controls')).toBe('editor-perguntaDia');
    balao().click();
    expect(abriu).toBe(1);
  });

  it('aberta mostra o campo, e tocar de novo emite fechar', () => {
    montar({ aberta: true });
    expect(balao().getAttribute('aria-expanded')).toBe('true');
    expect(el().querySelector('#editor-perguntaDia')).toBeTruthy();
    balao().click();
    expect(fechou).toBe(1);
  });

  it('digitar emite o texto novo', () => {
    montar({ aberta: true });
    const area = el().querySelector('textarea') as HTMLTextAreaElement;
    area.value = 'Oi';
    area.dispatchEvent(new Event('input'));
    expect(alterou).toEqual(['Oi']);
  });

  it('texto em alterada mostra "Voltar ao texto padrão", que emite restaurar', () => {
    montar({ texto: 'Que dia?', aberta: true });
    const voltar = Array.from(el().querySelectorAll('button')).find((b) => b.textContent?.includes('Voltar ao texto padrão')) as HTMLButtonElement;
    voltar.click();
    expect(restaurou).toBe(1);
  });

  it('sem texto próprio não há "Voltar ao texto padrão"', () => {
    montar({ aberta: true });
    expect(el().textContent).not.toContain('Voltar ao texto padrão');
  });

  it('botões de variável com rótulo e uma para cada variável permitida', () => {
    montar({ aberta: true });
    const vars = Array.from(el().querySelectorAll('.var')).map((b) => b.textContent?.trim());
    expect(vars).toContain('{salao}');
    expect(vars).toContain('{preco}');
    expect(el().querySelector('.var')!.getAttribute('aria-label')).toBeTruthy();
  });

  it('inserir variável no cursor emite o texto com {nome} e não passa do limite', () => {
    montar({ texto: 'Oi', aberta: true });
    const area = el().querySelector('textarea') as HTMLTextAreaElement;
    area.setSelectionRange(0, 0);
    (el().querySelector('.var') as HTMLButtonElement).click();
    expect(alterou).toEqual(['{salao}Oi']);
  });

  it('texto com HTML aparece literal', () => {
    montar({ texto: '<img src=x><b>n</b>' });
    expect(el().querySelector('img')).toBeNull();
    expect(el().querySelector('.balao__texto')!.textContent).toContain('<img src=x>');
  });

  it('Esc fecha quando aberta', () => {
    montar({ aberta: true });
    el().querySelector('.frase')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(fechou).toBe(1);
  });

  function area(): HTMLTextAreaElement {
    return el().querySelector('textarea') as HTMLTextAreaElement;
  }
  function inserirSalao(): void {
    (Array.from(el().querySelectorAll('.var')).find((b) => b.textContent === '{salao}') as HTMLButtonElement).click();
  }

  it('texto só com espaços não é alterada e mostra o padrão', () => {
    montar({ texto: '   ' });
    expect(el().querySelector('.ponto')).toBeNull();
    expect(el().querySelector('.balao__texto')!.textContent).toContain('Qual dia?');
  });

  for (const [nome, pos, esperado] of [['começo', 0, '{salao}AB'], ['meio', 1, 'A{salao}B'], ['fim', 2, 'AB{salao}']] as const) {
    it(`variável no ${nome} do texto, com o cursor depois dela`, () => {
      montar({ texto: 'AB', aberta: true });
      area().setSelectionRange(pos, pos);
      inserirSalao();
      expect(alterou).toEqual([esperado]);
      expect(area().selectionStart).toBe(pos + '{salao}'.length);
    });
  }

  it('variável substitui a seleção e o cursor fica depois dela, com o foco no campo', () => {
    montar({ texto: 'Oi fulano!', aberta: true });
    area().setSelectionRange(3, 9);
    inserirSalao();
    expect(alterou).toEqual(['Oi {salao}!']);
    expect(area().selectionStart).toBe(3 + '{salao}'.length);
    expect(area().selectionEnd).toBe(3 + '{salao}'.length);
    expect(document.activeElement).toBe(area());
  });

  it('variável usa o que está no campo, mesmo se o texto do pai ainda não chegou', () => {
    montar({ texto: 'Oi', aberta: true });
    area().value = 'Oi, tudo bem';
    area().setSelectionRange(12, 12);
    inserirSalao();
    expect(alterou).toEqual(['Oi, tudo bem{salao}']);
  });

  it('inserir que passaria de 800 caracteres não emite e avisa; digitar ou fechar apaga o aviso', () => {
    montar({ texto: 'a'.repeat(795), aberta: true });
    area().setSelectionRange(795, 795);
    inserirSalao();
    fixture.detectChanges();
    expect(alterou).toEqual([]);
    expect(el().querySelector('[role="alert"]')!.textContent).toContain('800');
    area().value = 'a'.repeat(790);
    area().dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(el().querySelector('[role="alert"]')).toBeNull();
    // aviso não reaparece ao reabrir
    area().value = 'a'.repeat(795);
    area().setSelectionRange(795, 795);
    inserirSalao();
    fixture.detectChanges();
    expect(el().querySelector('[role="alert"]')).toBeTruthy();
    fixture.componentRef.setInput('aberta', false);
    fixture.detectChanges();
    fixture.componentRef.setInput('aberta', true);
    fixture.detectChanges();
    expect(el().querySelector('[role="alert"]')).toBeNull();
  });

  it('substituir seleção grande pela variável cabe no limite mesmo com texto cheio', () => {
    montar({ texto: 'a'.repeat(800), aberta: true });
    area().setSelectionRange(0, 10);
    inserirSalao();
    expect(alterou.length).toBe(1);
    expect(alterou[0].length).toBe(800 - 10 + 7);
  });

  it('contador acompanha o tamanho do texto', () => {
    montar({ texto: 'abcde', aberta: true });
    expect(el().querySelector('.contador')!.textContent).toContain('5/800');
  });

  it('Esc devolve o foco ao balão', () => {
    montar({ aberta: true });
    area().focus();
    area().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(fechou).toBe(1);
    expect(document.activeElement).toBe(balao());
  });

  it('Esc com o campo fechado não emite nada', () => {
    montar();
    el().querySelector('.frase')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(fechou).toBe(0);
  });

  it('ao abrir, o foco vai para o campo', () => {
    montar({ aberta: true });
    expect(document.activeElement).toBe(area());
  });

  it('campo tem label ligado e botão do balão aponta para o editor', () => {
    montar({ aberta: true });
    const label = el().querySelector('label')!;
    expect(label.htmlFor).toBe(area().id);
    expect(balao().getAttribute('aria-controls')).toBe(el().querySelector('.editor')!.id);
  });

  it('texto próprio igual ao padrão não oferece "Voltar ao texto padrão"', () => {
    montar({ texto: 'Qual dia?', aberta: true });
    expect(el().textContent).not.toContain('Voltar ao texto padrão');
  });
});
