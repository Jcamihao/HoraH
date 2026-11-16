import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FLUXO_PADRAO, validarFluxo, type Fluxo, type NoFluxo } from '@hora-h/shared';
import { FluxoPainelComponent } from './fluxo-painel.component';

type Menu = Extract<NoFluxo, { tipo: 'menu' }>;

describe('FluxoPainelComponent', () => {
  let fixture: ComponentFixture<FluxoPainelComponent>;
  let emitidos: Fluxo[];
  let fechou: number;
  let idAtual: string | null = null;

  function montar(fluxo: Fluxo, id: string | null, erros: string[] = []): void {
    TestBed.configureTestingModule({
      imports: [FluxoPainelComponent],
      providers: [provideZonelessChangeDetection()],
    });
    fixture = TestBed.createComponent(FluxoPainelComponent);
    emitidos = [];
    fechou = 0;
    idAtual = id;
    fixture.componentInstance.alterado.subscribe((f) => emitidos.push(f));
    fixture.componentInstance.fechar.subscribe(() => fechou++);
    fixture.componentRef.setInput('fluxo', fluxo);
    fixture.componentRef.setInput('no', id ? fluxo.nos.find((n) => n.id === id) ?? null : null);
    fixture.componentRef.setInput('erros', erros);
    fixture.detectChanges();
  }

  const elemento = (): HTMLElement => fixture.nativeElement as HTMLElement;
  /** Primeiro botão cujo texto contém o rótulo (botões de linha têm título e subtítulo). */
  const botao = (rotulo: string): HTMLButtonElement =>
    Array.from(elemento().querySelectorAll('button')).find((b) => (b.textContent ?? '').includes(rotulo)) as HTMLButtonElement;
  const campo = (seletor: string): HTMLElement => elemento().querySelector(seletor) as HTMLElement;
  function digitar(seletor: string, valor: string): void {
    const el = campo(seletor) as HTMLInputElement;
    el.value = valor;
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input'));
    fixture.detectChanges();
  }

  it('sem nó selecionado mostra a dica e nada para editar', () => {
    montar(structuredClone(FLUXO_PADRAO), null);
    expect(elemento().textContent).toContain('Escolha uma etapa para editar.');
    expect(elemento().querySelector('textarea')).toBeNull();
  });

  it('menu: editar o texto emite o fluxo com o texto novo', () => {
    montar(structuredClone(FLUXO_PADRAO), 'menu-inicio');
    digitar('#painel-texto', 'Oi! Em que posso ajudar?');
    expect(emitidos.length).toBe(1);
    expect((emitidos[0].nos[0] as { texto: string }).texto).toBe('Oi! Em que posso ajudar?');
  });

  it('menu: rótulo, destino da opção e "Escolha a etapa" (vazio) tirando a ligação', () => {
    montar(structuredClone(FLUXO_PADRAO), 'menu-inicio');
    digitar('#rotulo-0', 'Marcar');
    expect((emitidos[0].nos[0] as Menu).opcoes[0].rotulo).toBe('Marcar');
    digitar('#destino-1', 'agendar');
    expect((emitidos[1].nos[0] as Menu).opcoes[1].destino).toBe('agendar');
    digitar('#destino-1', '');
    expect((emitidos[2].nos[0] as Menu).opcoes[1].destino).toBe('');
  });

  it('menu: subir, descer e remover opção', () => {
    montar(structuredClone(FLUXO_PADRAO), 'menu-inicio');
    botao('↓').click();
    expect((emitidos[0].nos[0] as Menu).opcoes.map((o) => o.rotulo)).toEqual(['Meus agendamentos', 'Agendar']);
    botao('×').click();
    expect((emitidos[1].nos[0] as Menu).opcoes.length).toBe(1);
  });

  it('menu com uma opção: remover fica desligado e aparece o motivo', () => {
    const f = structuredClone(FLUXO_PADRAO);
    (f.nos[0] as Menu).opcoes = [{ rotulo: 'Só uma', destino: 'agendar' }];
    montar(f, 'menu-inicio');
    expect(botao('×').disabled).toBeTrue();
    expect(elemento().textContent).toContain('O menu precisa de pelo menos uma opção.');
  });

  it('menu com 9 opções: "Adicionar opção" fica desligado e aparece o motivo', () => {
    const f = structuredClone(FLUXO_PADRAO);
    (f.nos[0] as Menu).opcoes = Array.from({ length: 9 }, (_, i) => ({ rotulo: `o${i}`, destino: 'agendar' }));
    montar(f, 'menu-inicio');
    expect(botao('Adicionar opção').disabled).toBeTrue();
    expect(elemento().textContent).toContain('Máximo de 9 opções por menu.');
  });

  it('adicionar opção emite nova opção que volta ao próprio menu', () => {
    montar(structuredClone(FLUXO_PADRAO), 'menu-inicio');
    botao('Adicionar opção').click();
    expect((emitidos[0].nos[0] as Menu).opcoes.at(-1)).toEqual({ rotulo: 'Nova opção', destino: 'menu-inicio' });
  });

  it('"Definir como início" aparece no menu e troca o início', () => {
    const f = structuredClone(FLUXO_PADRAO);
    f.nos.push({ id: 'menu-2', tipo: 'menu', x: 0, y: 0, texto: 'Outro', opcoes: [{ rotulo: 'a', destino: 'menu-2' }] });
    montar(f, 'menu-2');
    botao('Definir como início').click();
    expect(emitidos[0].inicio).toBe('menu-2');
  });

  it('o início não pode ser removido: botão desligado com o motivo', () => {
    montar(structuredClone(FLUXO_PADRAO), 'menu-inicio');
    expect(botao('Remover etapa').disabled).toBeTrue();
    expect(elemento().textContent).toContain('O início do fluxo não pode ser removido.');
  });

  it('remover uma etapa emite o fluxo sem ela e fecha o painel', () => {
    montar(structuredClone(FLUXO_PADRAO), 'meus');
    botao('Remover etapa').click();
    expect(emitidos[0].nos.map((n) => n.id)).toEqual(['menu-inicio', 'agendar']);
    expect(fechou).toBe(1);
  });

  it('mensagem: destino "Terminar" tira a ligação; escolher uma etapa liga', () => {
    const f = structuredClone(FLUXO_PADRAO);
    f.nos.push({ id: 'msg', tipo: 'mensagem', x: 0, y: 0, texto: 'Obrigado', destino: 'meus' });
    montar(f, 'msg');
    digitar('#painel-destino', '');
    expect((emitidos[0].nos.find((n) => n.id === 'msg') as { destino: string | null }).destino).toBeNull();
    digitar('#painel-destino', 'agendar');
    expect((emitidos[1].nos.find((n) => n.id === 'msg') as { destino: string | null }).destino).toBe('agendar');
  });

  /** Aplica ao painel o último fluxo emitido, como a tela faria. */
  function reaplicar(): void {
    const f = emitidos[emitidos.length - 1];
    fixture.componentRef.setInput('fluxo', f);
    fixture.componentRef.setInput('no', f.nos.find((n) => n.id === idAtual) ?? null);
    fixture.detectChanges();
  }
  const balaoDe = (chave: string): HTMLButtonElement => elemento().querySelector(`#balao-${chave}`) as HTMLButtonElement;
  const idsDosBaloes = (): string[] => Array.from(elemento().querySelector('.fio')!.querySelectorAll('.balao')).map((b) => b.id);
  const textoDoBalao = (chave: string): string => balaoDe(chave).querySelector('.balao__texto')!.textContent!.trim();
  const fraseDo = (no: NoFluxo | undefined, chave: string): string => (no as unknown as { textos?: Record<string, string> }).textos?.[chave] ?? '';

  describe('bloco Agendar', () => {
    it('balões na ordem em que o cliente vê, com o texto atual ou o padrão', () => {
      const f = structuredClone(FLUXO_PADRAO);
      (f.nos.find((n) => n.id === 'agendar') as { textos: object }).textos = { perguntaDia: 'Que dia?' };
      montar(f, 'agendar');
      expect(idsDosBaloes()).toEqual([
        'balao-perguntaProfissional', 'balao-perguntaServico', 'balao-perguntaDia', 'balao-perguntaHorario',
        'balao-perguntaNome', 'balao-resumoTitulo', 'balao-avisoLgpd',
      ]);
      expect(textoDoBalao('perguntaDia')).toBe('Que dia?');
      expect(textoDoBalao('perguntaHorario')).toBe('Qual horário?');
    });

    it('etiquetas cinzas do sistema aparecem e não têm campo nem botão', () => {
      montar(structuredClone(FLUXO_PADRAO), 'agendar');
      const etiquetas = Array.from(elemento().querySelectorAll('.etiqueta')) as HTMLElement[];
      const textos = etiquetas.map((e) => e.textContent ?? '');
      expect(textos.some((t) => t.includes('[lista de profissionais]') && t.includes('0) Voltar'))).toBeTrue();
      expect(textos.some((t) => t.includes('[lista de serviços, com duração e preço]'))).toBeTrue();
      expect(textos.some((t) => t.includes('1) Confirmar') && t.includes('2) Cancelar'))).toBeTrue();
      for (const e of etiquetas) {
        expect(e.querySelector('input, textarea, button, select')).toBeNull();
      }
    });

    it('abrir um balão fecha o anterior: só um campo aberto por vez', () => {
      montar(structuredClone(FLUXO_PADRAO), 'agendar');
      balaoDe('perguntaDia').click();
      fixture.detectChanges();
      expect(campo('#texto-perguntaDia')).toBeTruthy();
      balaoDe('perguntaHorario').click();
      fixture.detectChanges();
      expect(campo('#texto-perguntaDia')).toBeNull();
      expect(campo('#texto-perguntaHorario')).toBeTruthy();
      expect(elemento().querySelectorAll('textarea[id^="texto-"]').length).toBe(1);
    });

    it('aria-expanded acompanha o balão aberto', () => {
      montar(structuredClone(FLUXO_PADRAO), 'agendar');
      expect(balaoDe('perguntaDia').getAttribute('aria-expanded')).toBe('false');
      balaoDe('perguntaDia').click();
      fixture.detectChanges();
      expect(balaoDe('perguntaDia').getAttribute('aria-expanded')).toBe('true');
    });

    it('Esc fecha o campo e devolve o foco ao balão', () => {
      montar(structuredClone(FLUXO_PADRAO), 'agendar');
      balaoDe('perguntaDia').click();
      fixture.detectChanges();
      (campo('#texto-perguntaDia') as HTMLElement).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      fixture.detectChanges();
      expect(campo('#texto-perguntaDia')).toBeNull();
      expect(document.activeElement).toBe(balaoDe('perguntaDia'));
    });

    it('editar chama editarTextoBloco e o fluxo emitido traz o texto novo', () => {
      montar(structuredClone(FLUXO_PADRAO), 'agendar');
      balaoDe('perguntaDia').click();
      fixture.detectChanges();
      digitar('#texto-perguntaDia', 'Que dia da semana?');
      expect(emitidos.length).toBe(1);
      expect(fraseDo(emitidos[0].nos.find((n) => n.id === 'agendar'), 'perguntaDia')).toBe('Que dia da semana?');
    });

    it('campo vazio: a frase deixa de ser alterada e a chave some do fluxo', () => {
      const f = structuredClone(FLUXO_PADRAO);
      (f.nos.find((n) => n.id === 'agendar') as { textos: object }).textos = { perguntaDia: 'Que dia?' };
      montar(f, 'agendar');
      balaoDe('perguntaDia').click();
      fixture.detectChanges();
      expect(balaoDe('perguntaDia').closest('.frase')!.textContent).toContain('alterada');
      digitar('#texto-perguntaDia', '');
      expect((emitidos[0].nos.find((n) => n.id === 'agendar') as { textos: object }).textos).toEqual({});
      reaplicar();
      expect(balaoDe('perguntaDia').closest('.frase')!.textContent).not.toContain('alterada');
      expect(textoDoBalao('perguntaDia')).toBe('Qual dia?');
    });

    it('"Voltar ao texto padrão" só aparece em frase alterada e remove a chave', () => {
      const f = structuredClone(FLUXO_PADRAO);
      (f.nos.find((n) => n.id === 'agendar') as { textos: object }).textos = { perguntaDia: 'Que dia?' };
      montar(f, 'agendar');
      balaoDe('perguntaDia').click();
      fixture.detectChanges();
      const voltar = (): HTMLButtonElement | undefined => Array.from(elemento().querySelectorAll('button')).find((b) => b.textContent?.includes('Voltar ao texto padrão')) as HTMLButtonElement | undefined;
      expect(voltar()).toBeTruthy();
      voltar()!.click();
      expect((emitidos[0].nos.find((n) => n.id === 'agendar') as { textos: object }).textos).toEqual({});
      balaoDe('perguntaHorario').click();
      fixture.detectChanges();
      expect(voltar()).toBeUndefined();
    });

    it('contador "N frases alteradas" e "Restaurar todas" só com alguma alterada', () => {
      const f = structuredClone(FLUXO_PADRAO);
      montar(f, 'agendar');
      expect(elemento().textContent).toContain('Todas no texto padrão');
      expect(Array.from(elemento().querySelectorAll('button')).some((b) => b.textContent?.includes('Restaurar todas'))).toBeFalse();
      (f.nos.find((n) => n.id === 'agendar') as { textos: object }).textos = { perguntaDia: 'a', perguntaHorario: 'b' };
      const g = structuredClone(f);
      fixture.componentRef.setInput('fluxo', g);
      fixture.componentRef.setInput('no', g.nos.find((n) => n.id === 'agendar') ?? null);
      fixture.detectChanges();
      expect(elemento().textContent).toContain('2 frases alteradas');
      expect(Array.from(elemento().querySelectorAll('button')).some((b) => b.textContent?.includes('Restaurar todas'))).toBeTrue();
    });

    it('"Restaurar todas" pede confirmação inline e emite uma vez só', () => {
      const f = structuredClone(FLUXO_PADRAO);
      (f.nos.find((n) => n.id === 'agendar') as { textos: object }).textos = { perguntaDia: 'a', naoEntendi: 'b' };
      montar(f, 'agendar');
      const botaoTexto = (t: string): HTMLButtonElement => Array.from(elemento().querySelectorAll('button')).find((b) => b.textContent?.includes(t)) as HTMLButtonElement;
      botaoTexto('Restaurar todas').click();
      fixture.detectChanges();
      expect(elemento().textContent).toContain('Confirmar?');
      expect(emitidos.length).toBe(0);
      botaoTexto('Sim, restaurar todas').click();
      expect(emitidos.length).toBe(1);
      expect((emitidos[0].nos.find((n) => n.id === 'agendar') as { textos: object }).textos).toEqual({});
    });

    it('inserir variável põe {nome} na posição do cursor', () => {
      const f = structuredClone(FLUXO_PADRAO);
      (f.nos.find((n) => n.id === 'agendar') as { textos: object }).textos = { perguntaDia: 'Oi' };
      montar(f, 'agendar');
      balaoDe('perguntaDia').click();
      fixture.detectChanges();
      const area = campo('#texto-perguntaDia') as HTMLTextAreaElement;
      area.setSelectionRange(2, 2);
      const botaoVar = Array.from(elemento().querySelectorAll('.var')).find((b) => b.textContent === '{salao}') as HTMLButtonElement;
      botaoVar.click();
      expect((emitidos[0].nos.find((n) => n.id === 'agendar') as { textos: object }).textos).toEqual({ perguntaDia: 'Oi{salao}' });
    });

    it('contador de caracteres e limite do campo', () => {
      const f = structuredClone(FLUXO_PADRAO);
      (f.nos.find((n) => n.id === 'agendar') as { textos: object }).textos = { perguntaDia: 'abc' };
      montar(f, 'agendar');
      balaoDe('perguntaDia').click();
      fixture.detectChanges();
      expect(elemento().querySelector('.editor .contador')!.textContent).toContain('3/800');
      expect((campo('#texto-perguntaDia') as HTMLTextAreaElement).maxLength).toBe(800);
    });

    it('"Quando dá errado" vem recolhida; ao abrir mostra os seis casos', () => {
      montar(structuredClone(FLUXO_PADRAO), 'agendar');
      expect(elemento().querySelector('#casos-bloco')).toBeNull();
      const alternar = elemento().querySelector('.alternar') as HTMLButtonElement;
      expect(alternar.getAttribute('aria-expanded')).toBe('false');
      alternar.click();
      fixture.detectChanges();
      const ids = Array.from(elemento().querySelectorAll('#casos-bloco .balao')).map((b) => b.id);
      expect(ids).toEqual(['balao-naoEntendi', 'balao-nomeInvalido', 'balao-cancelouTudo', 'balao-semHorarios', 'balao-semDias', 'balao-diaLotado']);
      expect(elemento().textContent).toContain('Quando a resposta não bate com nenhuma opção');
    });

    it('mensagem de agendado: seção própria, com a explicação e o vazio', () => {
      montar(structuredClone(FLUXO_PADRAO), 'agendar');
      expect(elemento().textContent).toContain('Opcional. A confirmação normal já sai pela fila; deixe em branco para não enviar nada extra.');
      expect(textoDoBalao('agendado')).toBe('Vazio: não envia nada extra');
      balaoDe('agendado').click();
      fixture.detectChanges();
      digitar('#texto-agendado', 'Obrigado!');
      expect((emitidos[0].nos.find((n) => n.id === 'agendar') as { textos: object }).textos).toEqual({ agendado: 'Obrigado!' });
    });

    it('aviso de passos pulados aparece', () => {
      montar(structuredClone(FLUXO_PADRAO), 'agendar');
      expect(elemento().textContent).toContain('Alguns passos podem ser pulados: com um só profissional o bot vai direto ao serviço, e cliente já conhecido não é perguntado o nome.');
    });

    it('texto com HTML aparece como texto literal no balão', () => {
      const f = structuredClone(FLUXO_PADRAO);
      (f.nos.find((n) => n.id === 'agendar') as { textos: object }).textos = { perguntaDia: '<b>negrito</b>' };
      montar(f, 'agendar');
      expect(textoDoBalao('perguntaDia')).toBe('<b>negrito</b>');
      expect(elemento().querySelector('b')).toBeNull();
    });

    it('texto só com espaços não conta como alterada (o bot usa o padrão)', () => {
      const f = structuredClone(FLUXO_PADRAO);
      (f.nos.find((n) => n.id === 'agendar') as { textos: object }).textos = { perguntaDia: '   ' };
      montar(f, 'agendar');
      expect(elemento().textContent).toContain('Todas no texto padrão');
      expect(textoDoBalao('perguntaDia')).toBe('Qual dia?');
      expect(balaoDe('perguntaDia').closest('.frase')!.textContent).not.toContain('alterada');
    });

    it('texto salvo igual ao padrão não entra na contagem nem no "Restaurar todas"', () => {
      const f = structuredClone(FLUXO_PADRAO);
      (f.nos.find((n) => n.id === 'agendar') as { textos: object }).textos = { perguntaDia: 'Qual dia?', perguntaHorario: 'Hora?' };
      montar(f, 'agendar');
      expect(elemento().textContent).toContain('1 frase alterada');
      expect(elemento().textContent).not.toContain('2 frases');
    });

    it('"Restaurar todas" remove só as alteradas e o fluxo emitido continua válido', () => {
      const f = structuredClone(FLUXO_PADRAO);
      (f.nos.find((n) => n.id === 'agendar') as { textos: object }).textos = { perguntaDia: 'a', perguntaHorario: 'b', agendado: 'Obrigado', naoEntendi: 'c' };
      montar(f, 'agendar');
      expect(elemento().textContent).toContain('4 frases alteradas');
      const t = (x: string): HTMLButtonElement => Array.from(elemento().querySelectorAll('button')).find((b) => b.textContent?.includes(x)) as HTMLButtonElement;
      t('Restaurar todas').click();
      fixture.detectChanges();
      t('Não, manter').click();
      fixture.detectChanges();
      expect(emitidos.length).toBe(0);
      expect(elemento().textContent).toContain('4 frases alteradas');
      t('Restaurar todas').click();
      fixture.detectChanges();
      t('Sim, restaurar todas').click();
      expect(emitidos.length).toBe(1);
      expect((emitidos[0].nos.find((n) => n.id === 'agendar') as { textos: object }).textos).toEqual({});
      expect(validarFluxo(emitidos[0])).toEqual([]);
      // Só campos do tipo Fluxo no corpo do PUT.
      expect(Object.keys(emitidos[0]).sort()).toEqual(['inicio', 'nos', 'versao']);
    });

    it('editar e voltar ao padrão emitem fluxos que passam em validarFluxo', () => {
      montar(structuredClone(FLUXO_PADRAO), 'agendar');
      balaoDe('perguntaDia').click();
      fixture.detectChanges();
      digitar('#texto-perguntaDia', 'Que dia, {nome}?');
      expect(validarFluxo(emitidos[0])).toEqual([]);
      expect(Object.keys(emitidos[0]).sort()).toEqual(['inicio', 'nos', 'versao']);
    });

    it('trocar de nó fecha o balão aberto', () => {
      const f = structuredClone(FLUXO_PADRAO);
      montar(f, 'agendar');
      balaoDe('perguntaDia').click();
      fixture.detectChanges();
      expect(campo('#texto-perguntaDia')).toBeTruthy();
      fixture.componentRef.setInput('no', f.nos.find((n) => n.id === 'meus')!);
      fixture.detectChanges();
      fixture.componentRef.setInput('no', f.nos.find((n) => n.id === 'agendar')!);
      fixture.detectChanges();
      expect(campo('#texto-perguntaDia')).toBeNull();
      expect(elemento().querySelectorAll('textarea').length).toBe(0);
    });

    it('recolher "Quando dá errado" fecha a frase aberta dentro dela', () => {
      montar(structuredClone(FLUXO_PADRAO), 'agendar');
      const alternar = (): HTMLButtonElement => elemento().querySelector('.alternar') as HTMLButtonElement;
      alternar().click();
      fixture.detectChanges();
      balaoDe('naoEntendi').click();
      fixture.detectChanges();
      expect(campo('#texto-naoEntendi')).toBeTruthy();
      alternar().click();
      fixture.detectChanges();
      alternar().click();
      fixture.detectChanges();
      expect(campo('#texto-naoEntendi')).toBeNull();
    });

    it('seção recolhida mostra quantas frases alteradas há dentro', () => {
      const f = structuredClone(FLUXO_PADRAO);
      (f.nos.find((n) => n.id === 'agendar') as { textos: object }).textos = { naoEntendi: 'x', diaLotado: 'y' };
      montar(f, 'agendar');
      expect((elemento().querySelector('.alternar') as HTMLElement).textContent).toContain('2 alteradas');
    });
  });

  describe('bloco Meus agendamentos', () => {
    it('"Restaurar todas" também vale para Meus agendamentos', () => {
      const f = structuredClone(FLUXO_PADRAO);
      (f.nos.find((n) => n.id === 'meus') as { textos: object }).textos = { listaTitulo: 'x', semAgendamentos: 'y' };
      montar(f, 'meus');
      expect(elemento().textContent).toContain('2 frases alteradas');
      const t = (x: string): HTMLButtonElement => Array.from(elemento().querySelectorAll('button')).find((b) => b.textContent?.includes(x)) as HTMLButtonElement;
      t('Restaurar todas').click();
      fixture.detectChanges();
      t('Sim, restaurar todas').click();
      expect((emitidos[0].nos.find((n) => n.id === 'meus') as { textos: object }).textos).toEqual({});
    });
    it('as 7 frases: 6 no fio e semAgendamentos em "Outros casos"', () => {
      montar(structuredClone(FLUXO_PADRAO), 'meus');
      expect(idsDosBaloes()).toEqual([
        'balao-listaTitulo', 'balao-listaRodape', 'balao-menuAcao', 'balao-remarcarConfirma', 'balao-remarcarMantido', 'balao-cancelado',
      ]);
      expect(campo('#texto-perguntaDia')).toBeNull();
      (elemento().querySelector('.alternar') as HTMLButtonElement).click();
      fixture.detectChanges();
      expect(balaoDe('semAgendamentos')).toBeTruthy();
      expect(elemento().textContent).toContain('Outros casos');
    });

    it('etiqueta da lista de horários e nota de que remarcar usa o Agendar', () => {
      montar(structuredClone(FLUXO_PADRAO), 'meus');
      const textos = Array.from(elemento().querySelectorAll('.etiqueta')).map((e) => e.textContent ?? '');
      expect(textos.some((t) => t.includes('[lista dos seus horários'))).toBeTrue();
      expect(textos.some((t) => t.includes('frases do bloco Agendar'))).toBeTrue();
    });
  });

  describe('atendente', () => {
    function comAtendente(texto = 'Vou chamar alguém do {salao}.'): Fluxo {
      const f = structuredClone(FLUXO_PADRAO);
      f.nos.push({ id: 'at', tipo: 'atendente', x: 0, y: 0, texto });
      return f;
    }

    it('edita só o texto e emite o fluxo com o texto novo', () => {
      montar(comAtendente(), 'at');
      digitar('#painel-texto', 'Chamando alguém.');
      expect(emitidos.length).toBe(1);
      expect(emitidos[0].nos.find((n) => n.id === 'at')).toEqual(jasmine.objectContaining({ tipo: 'atendente', texto: 'Chamando alguém.' }));
    });

    it('o cabeçalho do grupo é "Mensagem do atendente"', () => {
      montar(comAtendente(), 'at');
      expect(elemento().textContent).toContain('Mensagem do atendente');
    });

    it('tem o contador de caracteres e a dica do que acontece', () => {
      montar(comAtendente('Oi'), 'at');
      expect(elemento().textContent).toContain('2/800');
      expect(elemento().textContent).toContain('O bot manda este texto, fica calado para esse cliente e a equipe é avisada.');
    });

    it('o único botão de variável é {salao}', () => {
      montar(comAtendente(), 'at');
      const vars = Array.from(elemento().querySelectorAll('.vars button')).map((b) => b.textContent?.trim());
      expect(vars).toEqual(['{salao}']);
    });

    it('inserir {salao} põe a variável no texto', () => {
      montar(comAtendente('Oi'), 'at');
      const area = campo('#painel-texto') as HTMLTextAreaElement;
      area.value = 'Oi';
      area.setSelectionRange(2, 2);
      (elemento().querySelector('.vars button') as HTMLButtonElement).click();
      expect((emitidos.at(-1)!.nos.find((n) => n.id === 'at') as { texto: string }).texto).toBe('Oi{salao}');
    });

    it('inserir {salao} troca o trecho selecionado e deixa o cursor depois da variável', () => {
      montar(comAtendente('Oi XX fim'), 'at');
      const area = campo('#painel-texto') as HTMLTextAreaElement;
      area.value = 'Oi XX fim';
      area.setSelectionRange(3, 5);
      (elemento().querySelector('.vars button') as HTMLButtonElement).click();
      expect((emitidos.at(-1)!.nos.find((n) => n.id === 'at') as { texto: string }).texto).toBe('Oi {salao} fim');
      expect(area.selectionStart).toBe(10);
      expect(area.selectionEnd).toBe(10);
    });

    it('o aviso lista só as variáveis que não saem, sem repetir e sem {salao}', () => {
      montar(comAtendente('{salao} {nome} {quando} {nome}'), 'at');
      const aviso = Array.from(elemento().querySelectorAll('.contador')).map((e) => e.textContent?.trim()).find((t) => t?.startsWith('Só'));
      expect(aviso).toBe('Só {salao} sai neste texto. Vira vazio: {nome}, {quando}');
    });

    it('sem outra variável não há aviso', () => {
      montar(comAtendente('Oi {salao}'), 'at');
      expect(elemento().textContent).not.toContain('Vira vazio');
    });

    it('avisa quando o texto usa outra variável (vira vazio no bot)', () => {
      montar(comAtendente('Oi {nome}, bem-vinda ao {salao}'), 'at');
      expect(elemento().textContent).toContain('Só {salao} sai neste texto. Vira vazio: {nome}');
    });

    it('não tem "Definir como início" nem opções de menu; pode ser removido', () => {
      montar(comAtendente(), 'at');
      expect(botao('Definir como início')).toBeUndefined();
      expect(elemento().querySelector('select')).toBeNull();
      expect(botao('Remover etapa').disabled).toBeFalse();
    });
  });
});
