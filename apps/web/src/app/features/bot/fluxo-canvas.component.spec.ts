import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FLUXO_PADRAO, LIMITE_NOS_FLUXO, validarFluxo, type Fluxo, type NoFluxo } from '@hora-h/shared';
import { FluxoCanvasComponent } from './fluxo-canvas.component';

function fluxoBase(): Fluxo {
  return structuredClone(FLUXO_PADRAO);
}

/** Menu com a opção 2 sem destino: permite testar ligar uma saída vazia. */
function fluxoComOpcaoLivre(): Fluxo {
  const f = fluxoBase();
  (f.nos[0] as Extract<NoFluxo, { tipo: 'menu' }>).opcoes[1].destino = '';
  return f;
}

function evento(tipo: string, alvo: Element, x: number, y: number): void {
  alvo.dispatchEvent(
    new PointerEvent(tipo, { bubbles: true, cancelable: true, pointerId: 1, button: 0, isPrimary: true, clientX: x, clientY: y }),
  );
}

function tecla(alvo: Element, key: string): void {
  alvo.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
}

describe('FluxoCanvasComponent', () => {
  let fixture: ComponentFixture<FluxoCanvasComponent>;
  let alterados: Fluxo[];
  let selecionados: (string | null)[];

  function montar(fluxo: Fluxo = fluxoBase(), extras: { erros?: string[]; avisos?: string[]; selecionado?: string | null } = {}): void {
    TestBed.configureTestingModule({
      imports: [FluxoCanvasComponent],
      providers: [provideZonelessChangeDetection()],
    });
    fixture = TestBed.createComponent(FluxoCanvasComponent);
    fixture.componentRef.setInput('fluxo', fluxo);
    fixture.componentRef.setInput('erros', extras.erros ?? []);
    fixture.componentRef.setInput('avisos', extras.avisos ?? []);
    fixture.componentRef.setInput('selecionadoId', extras.selecionado ?? null);
    alterados = [];
    selecionados = [];
    fixture.componentInstance.alterar.subscribe((f) => alterados.push(f));
    fixture.componentInstance.selecionar.subscribe((id) => selecionados.push(id));
    fixture.detectChanges();
  }

  const elemento = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const cartoes = (): HTMLElement[] => Array.from(elemento().querySelectorAll<HTMLElement>('.cartao'));
  const saidas = (): HTMLElement[] => Array.from(elemento().querySelectorAll<HTMLElement>('.saida'));
  const ligacoes = (): HTMLElement[] => Array.from(elemento().querySelectorAll<HTMLElement>('.ligacao-area'));
  const cabecalho = (card: HTMLElement): { x: number; y: number } => {
    const r = card.querySelector('.cartao__cab')!.getBoundingClientRect();
    return { x: r.left + 20, y: r.top + 10 };
  };
  const corpo = (card: HTMLElement): { x: number; y: number } => {
    const r = card.getBoundingClientRect();
    return { x: r.left + 100, y: r.top + 90 };
  };
  const centro = (el: HTMLElement): { x: number; y: number } => {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  };
  const textoAviso = (): string => elemento().querySelector('.aviso')?.textContent?.trim() ?? '';

  it('desenha um cartão por nó e uma saída por opção do menu (blocos prontos não têm saída)', () => {
    montar();
    expect(cartoes().length).toBe(3);
    expect(saidas().length).toBe(2);
    expect(ligacoes().length).toBe(2);
  });

  it('bloco pronto tem destaque e não tem pontinho de saída', () => {
    montar();
    const blocos = cartoes().filter((c) => c.classList.contains('cartao--bloco'));
    expect(blocos.length).toBe(2);
    expect(blocos[0].querySelector('hh-icon')).toBeTruthy();
  });

  it('marca o nó de início', () => {
    montar();
    expect(cartoes()[0].textContent).toContain('Início');
    expect(cartoes()[1].textContent).not.toContain('Início');
  });

  it('arrastar o cabeçalho muda x/y e emite o fluxo só ao soltar', () => {
    montar();
    const cab = cartoes()[2].querySelector('.cartao__cab')!;
    const p = cabecalho(cartoes()[2]);
    evento('pointerdown', cab, p.x, p.y);
    evento('pointermove', cab, p.x + 30, p.y + 10);
    expect(alterados.length).toBe(0);
    evento('pointerup', cab, p.x + 30, p.y + 10);
    expect(alterados.length).toBe(1);
    const meus = alterados[0].nos.find((n) => n.id === 'meus')!;
    expect(meus.x).toBe(410);
    expect(meus.y).toBe(250);
  });

  it('arrastar para fora da área respeita x e y >= 0', () => {
    montar();
    const cab = cartoes()[2].querySelector('.cartao__cab')!;
    const p = cabecalho(cartoes()[2]);
    evento('pointerdown', cab, p.x, p.y);
    evento('pointermove', cab, p.x - 5000, p.y - 5000);
    evento('pointerup', cab, p.x - 5000, p.y - 5000);
    const meus = alterados[0].nos.find((n) => n.id === 'meus')!;
    expect(meus.x).toBe(0);
    expect(meus.y).toBe(0);
  });

  it('um clique (sem arrastar) seleciona o nó e não mexe no fluxo', () => {
    montar();
    const card = cartoes()[1];
    const p = cabecalho(card);
    evento('pointerdown', card, p.x, p.y);
    evento('pointerup', card, p.x, p.y);
    expect(alterados.length).toBe(0);
    expect(selecionados).toEqual(['agendar']);
  });

  it('ligar: clicar na saída e depois no cartão de destino', () => {
    montar(fluxoComOpcaoLivre());
    const saida = saidas()[1];
    evento('pointerdown', saida, centro(saida).x, centro(saida).y);
    evento('pointerup', saida, centro(saida).x, centro(saida).y);
    fixture.detectChanges();
    expect(saida.getAttribute('aria-pressed')).toBe('true');
    expect(elemento().querySelector('.dica')?.textContent).toContain('Escolha o cartão de destino');

    const destino = cartoes()[1];
    const c = corpo(destino);
    evento('pointerdown', destino, c.x, c.y);
    evento('pointerup', destino, c.x, c.y);
    expect(alterados.length).toBe(1);
    const menu = alterados[0].nos[0] as Extract<NoFluxo, { tipo: 'menu' }>;
    expect(menu.opcoes[1].destino).toBe('agendar');
  });

  it('ligar soltando o arrasto da saída sobre um cartão', () => {
    montar(fluxoComOpcaoLivre());
    const saida = saidas()[1];
    const origem = centro(saida);
    evento('pointerdown', saida, origem.x, origem.y);
    const destino = centro(cartoes()[2]);
    evento('pointermove', saida, destino.x, destino.y);
    evento('pointerup', saida, destino.x, destino.y);
    expect(alterados.length).toBe(1);
    const menu = alterados[0].nos[0] as Extract<NoFluxo, { tipo: 'menu' }>;
    expect(menu.opcoes[1].destino).toBe('meus');
  });

  it('soltar o arrasto da saída no vazio não liga e avisa', () => {
    montar(fluxoComOpcaoLivre());
    const saida = saidas()[1];
    const origem = centro(saida);
    evento('pointerdown', saida, origem.x, origem.y);
    evento('pointermove', saida, 5, 5);
    evento('pointerup', saida, 5, 5);
    expect(alterados.length).toBe(0);
    fixture.detectChanges();
    expect(textoAviso()).toContain('Solte sobre um cartão');
  });

  it('ligar a um cartão sem ser o destino certo: ligar a si mesmo é recusado e fica no modo ligar', () => {
    montar(fluxoComOpcaoLivre());
    const saida = saidas()[1];
    evento('pointerdown', saida, centro(saida).x, centro(saida).y);
    evento('pointerup', saida, centro(saida).x, centro(saida).y);
    const menuCard = cartoes()[0];
    const c = corpo(menuCard);
    evento('pointerdown', menuCard, c.x, c.y);
    evento('pointerup', menuCard, c.x, c.y);
    expect(alterados.length).toBe(0);
    fixture.detectChanges();
    expect(textoAviso()).toContain('não pode ligar nele mesmo');
  });

  it('clique numa ligação remove (desligar): a opção fica sem destino', () => {
    montar();
    ligacoes()[0].dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(alterados.length).toBe(1);
    const menu = alterados[0].nos[0] as Extract<NoFluxo, { tipo: 'menu' }>;
    expect(menu.opcoes[0].destino).toBe('');
  });

  it('ligação é focável e Enter remove pelo teclado', () => {
    montar();
    const area = ligacoes()[1];
    expect(area.getAttribute('tabindex')).toBe('0');
    tecla(area, 'Enter');
    expect(alterados.length).toBe(1);
  });

  it('Esc cancela o modo ligar', () => {
    montar(fluxoComOpcaoLivre());
    const saida = saidas()[1];
    evento('pointerdown', saida, centro(saida).x, centro(saida).y);
    evento('pointerup', saida, centro(saida).x, centro(saida).y);
    fixture.detectChanges();
    expect(fixture.componentInstance['ligando']()).not.toBeNull();
    tecla(elemento().querySelector('.tela')!, 'Escape');
    fixture.detectChanges();
    expect(fixture.componentInstance['ligando']()).toBeNull();
    expect(elemento().querySelector('.dica')?.textContent).toContain('Arraste pelo cabeçalho');
  });

  it('teclado: setas movem o cartão 8 px', () => {
    montar();
    tecla(cartoes()[2], 'ArrowRight');
    expect(alterados.length).toBe(1);
    expect(alterados[0].nos.find((n) => n.id === 'meus')!.x).toBe(388);
    tecla(cartoes()[2], 'ArrowDown');
    expect(alterados[1].nos.find((n) => n.id === 'meus')!.y).toBe(248);
  });

  it('teclado: Enter seleciona o nó', () => {
    montar();
    tecla(cartoes()[1], 'Enter');
    expect(selecionados).toEqual(['agendar']);
  });

  it('Delete remove um nó comum', () => {
    montar();
    tecla(cartoes()[2], 'Delete');
    expect(alterados.length).toBe(1);
    expect(alterados[0].nos.map((n) => n.id)).not.toContain('meus');
  });

  it('Delete no início não remove e mostra o motivo', () => {
    montar();
    tecla(cartoes()[0], 'Delete');
    expect(alterados.length).toBe(0);
    fixture.detectChanges();
    expect(textoAviso()).toContain('não pode ser removido');
  });

  it('nó com erro: borda de erro e motivo ao selecionar', () => {
    const invalido = fluxoBase();
    (invalido.nos[0] as Extract<NoFluxo, { tipo: 'menu' }>).texto = '';
    const erros = validarFluxo(invalido);
    montar(invalido, { erros, selecionado: 'menu-inicio' });
    expect(cartoes()[0].classList).toContain('cartao--erro');
    expect(cartoes()[1].classList).not.toContain('cartao--erro');
    expect(elemento().querySelector('.motivo')?.textContent).toContain('o texto não pode ficar vazio');
  });

  it('aviso de nó inacessível aparece no cartão', () => {
    montar(fluxoBase(), { avisos: ['Nó "meus" não é alcançado a partir do início: o cliente nunca vai vê-lo.'] });
    expect(cartoes()[2].textContent).toContain('Inacessível');
    expect(cartoes()[0].textContent).not.toContain('Inacessível');
  });

  it('texto do dono aparece como texto, sem interpretar HTML', () => {
    const f = fluxoBase();
    (f.nos[0] as Extract<NoFluxo, { tipo: 'menu' }>).texto = '<img src=x onerror=alert(1)>';
    montar(f);
    expect(elemento().querySelector('img')).toBeNull();
    expect(cartoes()[0].textContent).toContain('<img src=x onerror=alert(1)>');
  });
  // ------------------------------------------------------------ revisão (bugs de interação)

  it('arrasto com vários pointermove não martela: nada sai antes de soltar, e sai uma vez só', () => {
    montar();
    const cab = cartoes()[2].querySelector('.cartao__cab')!;
    const p = cabecalho(cartoes()[2]);
    evento('pointerdown', cab, p.x, p.y);
    for (let i = 1; i <= 10; i += 1) evento('pointermove', cab, p.x + i * 5, p.y + i * 3);
    expect(alterados.length).toBe(0);
    evento('pointerup', cab, p.x + 50, p.y + 30);
    expect(alterados.length).toBe(1);
    expect(alterados[0].nos.find((n) => n.id === 'meus')!.x).toBe(430);
  });

  it('soltar depois de arrastar não seleciona o nó', () => {
    montar();
    const cab = cartoes()[2].querySelector('.cartao__cab')!;
    const p = cabecalho(cartoes()[2]);
    evento('pointerdown', cab, p.x, p.y);
    evento('pointermove', cab, p.x + 40, p.y);
    evento('pointerup', cab, p.x + 40, p.y);
    expect(selecionados).toEqual([]);
  });

  it('movimento minúsculo (abaixo do limiar) é clique: seleciona e não move', () => {
    montar();
    const cab = cartoes()[2].querySelector('.cartao__cab')!;
    const p = cabecalho(cartoes()[2]);
    evento('pointerdown', cab, p.x, p.y);
    evento('pointermove', cab, p.x + 2, p.y + 1);
    evento('pointerup', cab, p.x + 2, p.y + 1);
    expect(alterados.length).toBe(0);
    expect(selecionados).toEqual(['meus']);
  });

  it('arrastar pelo corpo do cartão não move (só o cabeçalho arrasta)', () => {
    montar();
    const card = cartoes()[2];
    const c = corpo(card);
    evento('pointerdown', card, c.x, c.y);
    evento('pointermove', card, c.x + 80, c.y + 80);
    evento('pointerup', card, c.x + 80, c.y + 80);
    expect(alterados.length).toBe(0);
  });

  it('pointercancel no meio do arrasto: o cartão volta e soltar depois não grava', () => {
    montar();
    const card = cartoes()[2];
    const cab = card.querySelector('.cartao__cab')!;
    const p = cabecalho(card);
    evento('pointerdown', cab, p.x, p.y);
    evento('pointermove', cab, p.x + 60, p.y + 60);
    fixture.detectChanges();
    expect(card.style.left).toBe('440px');
    evento('pointercancel', cab, p.x + 60, p.y + 60);
    fixture.detectChanges();
    expect(card.style.left).toBe('380px');
    evento('pointerup', cab, p.x + 60, p.y + 60);
    expect(alterados.length).toBe(0);
    expect(selecionados).toEqual([]);
  });

  it('lostpointercapture sem pointerup: o gesto termina e o cartão não fica preso', () => {
    montar();
    const card = cartoes()[2];
    const cab = card.querySelector('.cartao__cab')!;
    const p = cabecalho(card);
    evento('pointerdown', cab, p.x, p.y);
    evento('pointermove', cab, p.x + 60, p.y);
    evento('lostpointercapture', cab, p.x + 60, p.y);
    fixture.detectChanges();
    expect(fixture.componentInstance['gesto']()).toBeNull();
    expect(card.style.left).toBe('380px');
    evento('pointermove', cab, p.x + 200, p.y);
    fixture.detectChanges();
    expect(card.style.left).toBe('380px');
  });

  it('lostpointercapture de outro ponteiro não encerra o gesto', () => {
    montar();
    const cab = cartoes()[2].querySelector('.cartao__cab')!;
    const p = cabecalho(cartoes()[2]);
    evento('pointerdown', cab, p.x, p.y);
    cab.dispatchEvent(new PointerEvent('lostpointercapture', { bubbles: true, pointerId: 99 }));
    expect(fixture.componentInstance['gesto']()).not.toBeNull();
  });

  it('Esc no meio do arrasto do cartão cancela: nada é gravado ao soltar', () => {
    montar();
    const card = cartoes()[2];
    const cab = card.querySelector('.cartao__cab')!;
    const p = cabecalho(card);
    evento('pointerdown', cab, p.x, p.y);
    evento('pointermove', cab, p.x + 60, p.y);
    tecla(card, 'Escape');
    evento('pointerup', cab, p.x + 60, p.y);
    expect(alterados.length).toBe(0);
  });

  it('as saídas têm alvo de pelo menos 44 px e as vizinhas não se sobrepõem', () => {
    montar();
    const [a, b] = saidas().map((e) => e.getBoundingClientRect());
    expect(a.width).toBeGreaterThanOrEqual(44);
    expect(a.height).toBeGreaterThanOrEqual(44);
    expect(a.bottom).toBeLessThanOrEqual(b.top + 0.5);
  });

  it('arrastar a saída e soltar sobre o próprio cartão não liga e avisa', () => {
    montar(fluxoComOpcaoLivre());
    const saida = saidas()[1];
    const origem = centro(saida);
    evento('pointerdown', saida, origem.x, origem.y);
    const dentro = corpo(cartoes()[0]);
    evento('pointermove', saida, dentro.x, dentro.y);
    evento('pointerup', saida, dentro.x, dentro.y);
    expect(alterados.length).toBe(0);
    fixture.detectChanges();
    expect(textoAviso()).toContain('não pode ligar nele mesmo');
  });

  it('Esc no meio do arrasto da saída cancela: soltar sobre um cartão não liga', () => {
    montar(fluxoComOpcaoLivre());
    const saida = saidas()[1];
    const origem = centro(saida);
    evento('pointerdown', saida, origem.x, origem.y);
    const alvo = centro(cartoes()[2]);
    evento('pointermove', saida, alvo.x, alvo.y);
    tecla(saida, 'Escape');
    evento('pointerup', saida, alvo.x, alvo.y);
    expect(alterados.length).toBe(0);
  });

  it('ligar uma opção que já tinha destino troca o destino (uma ligação por opção)', () => {
    montar();
    const saida = saidas()[0];
    evento('pointerdown', saida, centro(saida).x, centro(saida).y);
    evento('pointerup', saida, centro(saida).x, centro(saida).y);
    const alvo = cartoes()[2];
    const c = corpo(alvo);
    evento('pointerdown', alvo, c.x, c.y);
    evento('pointerup', alvo, c.x, c.y);
    const menu = alterados[0].nos[0] as Extract<NoFluxo, { tipo: 'menu' }>;
    expect(menu.opcoes[0].destino).toBe('meus');
    expect(menu.opcoes.length).toBe(2);
  });

  it('clicar de novo na saída ativa sai do modo ligar', () => {
    montar(fluxoComOpcaoLivre());
    const saida = saidas()[1];
    for (let i = 0; i < 2; i += 1) {
      evento('pointerdown', saida, centro(saida).x, centro(saida).y);
      evento('pointerup', saida, centro(saida).x, centro(saida).y);
    }
    expect(fixture.componentInstance['ligando']()).toBeNull();
  });

  it('remover um nó limpa as ligações que apontavam para ele', () => {
    montar();
    tecla(cartoes()[2], 'Delete');
    const menu = alterados[0].nos[0] as Extract<NoFluxo, { tipo: 'menu' }>;
    expect(menu.opcoes[1].destino).toBe('');
    expect(menu.opcoes[0].destino).toBe('agendar');
  });

  it('remover um nó selecionado limpa a seleção', () => {
    montar(fluxoBase(), { selecionado: 'meus' });
    tecla(cartoes()[2], 'Delete');
    expect(selecionados).toEqual([null]);
  });

  it('Delete num nó não selecionado não mexe na seleção', () => {
    montar(fluxoBase(), { selecionado: 'agendar' });
    tecla(cartoes()[2], 'Delete');
    expect(selecionados).toEqual([]);
  });

  it('depois de remover um nó ou uma ligação, o foco vai para o canvas (não se perde)', () => {
    montar();
    cartoes()[2].focus();
    tecla(cartoes()[2], 'Delete');
    expect(document.activeElement).toBe(elemento().querySelector('.tela'));
    (elemento().querySelector('.tela') as HTMLElement).blur();
    ligacoes()[0].focus();
    tecla(ligacoes()[0], 'Delete');
    expect(document.activeElement).toBe(elemento().querySelector('.tela'));
  });

  it('Espaço no cartão seleciona, como Enter', () => {
    montar();
    tecla(cartoes()[1], ' ');
    expect(selecionados).toEqual(['agendar']);
  });

  it('seta no limite (x = 0) não grava nada', () => {
    const f = fluxoBase();
    f.nos[2].x = 0;
    montar(f);
    tecla(cartoes()[2], 'ArrowLeft');
    expect(alterados.length).toBe(0);
  });

  it('seta para a esquerda perto de 0 trava em 0 (nunca negativo)', () => {
    const f = fluxoBase();
    f.nos[2].x = 3;
    montar(f);
    tecla(cartoes()[2], 'ArrowLeft');
    expect(alterados[0].nos.find((n) => n.id === 'meus')!.x).toBe(0);
  });

  it('tecla qualquer num cartão não mexe em nada', () => {
    montar();
    tecla(cartoes()[2], 'a');
    expect(alterados.length).toBe(0);
    expect(selecionados.length).toBe(0);
  });

  it('com o canvas rolado, soltar a saída sobre o cartão usa a posição real do cartão na tela', () => {
    const f = fluxoComOpcaoLivre();
    f.nos[2].x = 1500;
    f.nos[2].y = 900;
    montar(f);
    const area = elemento().querySelector<HTMLElement>('.area')!;
    area.scrollLeft = 700;
    area.scrollTop = 300;
    expect(area.scrollLeft).toBeGreaterThan(0);
    expect(area.scrollTop).toBeGreaterThan(0);
    const saida = saidas()[1];
    const origem = centro(saida);
    evento('pointerdown', saida, origem.x, origem.y);
    const alvo = centro(cartoes()[2]);
    evento('pointermove', saida, alvo.x, alvo.y);
    evento('pointerup', saida, alvo.x, alvo.y);
    const menu = alterados[0].nos[0] as Extract<NoFluxo, { tipo: 'menu' }>;
    expect(menu.opcoes[1].destino).toBe('meus');
  });

  it('com o canvas rolado, a linha de prévia termina no cursor (coordenada do canvas, não da janela)', () => {
    const f = fluxoComOpcaoLivre();
    f.nos[2].x = 1500;
    f.nos[2].y = 900;
    montar(f);
    const area = elemento().querySelector<HTMLElement>('.area')!;
    area.scrollLeft = 500;
    area.scrollTop = 200;
    const tela = elemento().querySelector<HTMLElement>('.tela')!;
    const saida = saidas()[1];
    evento('pointerdown', saida, centro(saida).x, centro(saida).y);
    const r = tela.getBoundingClientRect();
    evento('pointermove', saida, r.left + 700, r.top + 400);
    fixture.detectChanges();
    expect(elemento().querySelector('.previa')?.getAttribute('d')).toMatch(/700 400$/);
  });

  it('o canvas rola dentro da área: a página não ganha rolagem horizontal', () => {
    const f = fluxoBase();
    f.nos[2].x = 3000;
    montar(f);
    const area = elemento().querySelector<HTMLElement>('.area')!;
    expect(area.scrollWidth).toBeGreaterThan(area.clientWidth);
    expect(getComputedStyle(area).overflowX).toBe('auto');
  });

  it('origem que sumiu enquanto ligava: sai do modo ligar em vez de travar', () => {
    montar(fluxoComOpcaoLivre());
    const saida = saidas()[1];
    evento('pointerdown', saida, centro(saida).x, centro(saida).y);
    evento('pointerup', saida, centro(saida).x, centro(saida).y);
    const semMenu = fluxoBase();
    semMenu.nos = semMenu.nos.slice(1);
    fixture.componentRef.setInput('fluxo', semMenu);
    fixture.detectChanges();
    const alvo = cartoes()[0];
    const c = corpo(alvo);
    evento('pointerdown', alvo, c.x, c.y);
    evento('pointerup', alvo, c.x, c.y);
    expect(fixture.componentInstance['ligando']()).toBeNull();
  });

  describe('atendente', () => {
    /** Padrão + nó atendente ligado pela opção 3 do menu. */
    function comAtendente(): Fluxo {
      const f = fluxoBase();
      (f.nos[0] as Extract<NoFluxo, { tipo: 'menu' }>).opcoes.push({ rotulo: 'Falar com alguém', destino: 'at' });
      f.nos.push({ id: 'at', tipo: 'atendente', x: 500, y: 40, texto: 'Vou chamar alguém.' });
      return f;
    }
    const cartaoDe = (texto: string): HTMLElement => cartoes().find((c) => c.textContent?.includes(texto)) as HTMLElement;

    it('o cartão do atendente tem classe própria, selo "Pede atendente" e nenhum ponto de saída', () => {
      montar(comAtendente());
      const c = cartaoDe('Vou chamar alguém.');
      expect(c.classList).toContain('cartao--atendente');
      expect(c.textContent).toContain('Atendente');
      expect(c.querySelector('.selo')?.textContent?.trim()).toBe('Pede atendente');
      // Saídas: uma por opção do menu (3 opções na base + 1 nova = 3), nenhuma do atendente.
      expect(saidas().length).toBe(3);
      expect(saidas().every((s) => !s.getAttribute('aria-label')?.includes('atendente'))).toBeTrue();
    });

    it('o rótulo acessível diz que o bot fica calado', () => {
      montar(comAtendente());
      expect(cartaoDe('Vou chamar alguém.').getAttribute('aria-label')).toContain('O bot fica calado e a equipe é avisada.');
    });

    it('"Atendente" fica ligado quando não existe e desligado com o motivo visível quando já existe', () => {
      montar(fluxoBase());
      const botaoAt = (): HTMLButtonElement => Array.from(elemento().querySelectorAll<HTMLButtonElement>('.barra button')).find((b) => b.textContent?.trim() === 'Atendente')!;
      expect(botaoAt().disabled).toBeFalse();
      expect(elemento().querySelector('.motivo-add')).toBeNull();
      fixture.componentRef.setInput('fluxo', comAtendente());
      fixture.detectChanges();
      expect(botaoAt().disabled).toBeTrue();
      expect(elemento().querySelector('.motivo-add')?.textContent?.trim()).toBe('O fluxo já tem um bloco de atendente.');
    });

    /** Menu com a opção 2 livre e o atendente solto no canvas. */
    function comOpcaoLivreEAtendente(): Fluxo {
      const f = fluxoComOpcaoLivre();
      f.nos.push({ id: 'at', tipo: 'atendente', x: 500, y: 40, texto: 'Vou chamar alguém.' });
      return f;
    }
    const destinoDaOpcao2 = (): string => (alterados[0].nos[0] as Extract<NoFluxo, { tipo: 'menu' }>).opcoes[1].destino;

    it('ligar com o mouse: a saída do menu pode apontar para o atendente', () => {
      montar(comOpcaoLivreEAtendente());
      const saida = saidas()[1];
      evento('pointerdown', saida, centro(saida).x, centro(saida).y);
      evento('pointerup', saida, centro(saida).x, centro(saida).y);
      const alvo = cartaoDe('Vou chamar alguém.');
      const c = corpo(alvo);
      evento('pointerdown', alvo, c.x, c.y);
      evento('pointerup', alvo, c.x, c.y);
      expect(destinoDaOpcao2()).toBe('at');
    });

    it('ligar com o teclado: Enter na saída e Enter no cartão do atendente', () => {
      montar(comOpcaoLivreEAtendente());
      tecla(saidas()[1], 'Enter');
      tecla(cartaoDe('Vou chamar alguém.'), 'Enter');
      expect(destinoDaOpcao2()).toBe('at');
    });

    it('Delete e Backspace removem o atendente e limpam a opção que apontava para ele', () => {
      for (const key of ['Delete', 'Backspace']) {
        montar(comAtendente());
        tecla(cartaoDe('Vou chamar alguém.'), key);
        expect(alterados.length).toBe(1);
        expect(alterados[0].nos.map((n) => n.id)).not.toContain('at');
        expect((alterados[0].nos[0] as Extract<NoFluxo, { tipo: 'menu' }>).opcoes[2].destino).toBe('');
        TestBed.resetTestingModule();
      }
    });

    it('arrastar pelo cabeçalho move o atendente', () => {
      montar(comAtendente());
      const card = cartaoDe('Vou chamar alguém.');
      const cab = card.querySelector('.cartao__cab')!;
      const p = cabecalho(card);
      evento('pointerdown', cab, p.x, p.y);
      evento('pointermove', cab, p.x + 30, p.y + 20);
      evento('pointerup', cab, p.x + 30, p.y + 20);
      const no = alterados[0].nos.find((n) => n.id === 'at')!;
      expect(no.x).toBe(530);
      expect(no.y).toBe(60);
    });

    it('com o fluxo cheio e o atendente já existente, o motivo continua visível', () => {
      const f = comAtendente();
      while (f.nos.length < LIMITE_NOS_FLUXO) f.nos.push({ id: `m-${f.nos.length}`, tipo: 'mensagem', x: 0, y: 0, texto: 'x', destino: null });
      montar(f);
      expect(elemento().querySelector('.motivo-add')?.textContent?.trim()).toBe('O fluxo já tem um bloco de atendente.');
    });

    it('o padrão não tem cartão de atendente', () => {
      montar(fluxoBase());
      expect(elemento().querySelector('.cartao--atendente')).toBeNull();
    });
  });
});
