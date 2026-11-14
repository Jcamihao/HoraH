import { FLUXO_PADRAO, LIMITE_NOS_FLUXO, validarFluxo, type Fluxo, type NoFluxo } from '@hora-h/shared';
import {
  adicionarNo,
  adicionarOpcao,
  definirInicio,
  desligar,
  editarRotulo,
  editarTexto,
  editarTextoBloco,
  errosDoNo,
  ligar,
  moverNo,
  moverOpcao,
  novoId,
  removerNo,
  removerOpcao,
} from './fluxo-editor';

const base = (): Fluxo => structuredClone(FLUXO_PADRAO);

function comMensagem(f: Fluxo, id = 'msg-1', destino: string | null = null): Fluxo {
  return { ...f, nos: [...f.nos, { id, tipo: 'mensagem', x: 0, y: 0, texto: 'Oi', destino }] };
}

function congelar<T>(valor: T): T {
  if (valor && typeof valor === 'object') {
    Object.values(valor).forEach(congelar);
    Object.freeze(valor);
  }
  return valor;
}

describe('fluxo-editor', () => {
  describe('imutabilidade', () => {
    it('nenhuma operação muda o fluxo recebido (entrada congelada: mutar lança erro)', () => {
      const f = congelar(comMensagem(comMensagem(base(), 'msg-2'), 'msg-1', 'msg-2'));
      const copia = structuredClone(f);
      const operacoes: (() => unknown)[] = [
        () => adicionarNo(f, 'menu', 1, 1),
        () => removerNo(f, 'agendar'),
        () => removerNo(f, 'msg-2'),
        () => moverNo(f, 'agendar', 5, 5),
        () => ligar(f, 'menu-inicio', 0, 'meus'),
        () => ligar(f, 'msg-1', null, 'agendar'),
        () => desligar(f, 'menu-inicio', 0),
        () => desligar(f, 'msg-1', null),
        () => adicionarOpcao(f, 'menu-inicio'),
        () => removerOpcao(f, 'menu-inicio', 0),
        () => moverOpcao(f, 'menu-inicio', 0, 'baixo'),
        () => editarTexto(f, 'menu-inicio', 'novo'),
        () => editarRotulo(f, 'menu-inicio', 0, 'novo'),
        () => editarTextoBloco(f, 'agendar', 'perguntaDia', 'novo'),
        () => editarTextoBloco(f, 'agendar', 'perguntaDia', ''),
        () => definirInicio(f, 'menu-inicio'),
      ];
      for (const op of operacoes) expect(op).not.toThrow();
      expect(f).toEqual(copia);
    });
  });

  describe('errosDoNo', () => {
    it('separa os erros do nó pelo id que o validador escreve', () => {
      const erros = validarFluxo(removerNo(base(), 'agendar').fluxo);
      expect(errosDoNo(erros, 'menu-inicio').length).toBeGreaterThan(0);
      expect(errosDoNo(erros, 'agendar')).toEqual([]);
    });

    it('não confunde um id que é prefixo de outro', () => {
      const erros = ['Nó "menu-1": liga para um nó que não existe ("x").', 'Nó "menu-10": texto obrigatório.'];
      expect(errosDoNo(erros, 'menu-1')).toEqual([erros[0]]);
    });

    it('id longo: casa com o corte de 40 caracteres do validador', () => {
      const id = 'a'.repeat(50);
      const erros = [`Nó "${'a'.repeat(40)}…": texto obrigatório.`];
      expect(errosDoNo(erros, id)).toEqual(erros);
    });
  });

  describe('novoId', () => {
    it('numera menus e mensagens sem repetir', () => {
      const f = comMensagem(base(), 'mensagem-1');
      expect(novoId(f, 'mensagem')).toBe('mensagem-2');
      expect(novoId(f, 'menu')).toBe('menu-1');
    });

    it('blocos prontos têm id fixo', () => {
      expect(novoId(base(), 'agendar')).toBe('agendar');
      expect(novoId(base(), 'meus')).toBe('meus');
    });
  });

  describe('adicionarNo', () => {
    it('adiciona menu com opção que volta a ele mesmo (válido)', () => {
      const r = adicionarNo(base(), 'menu', 10, 20);
      expect(r.erro).toBeUndefined();
      const novo = r.fluxo.nos.at(-1) as NoFluxo;
      expect(novo.tipo).toBe('menu');
      expect(novo.id).toBe('menu-1');
      expect(validarFluxo(r.fluxo)).toEqual([]);
    });

    it('recusa um segundo bloco Agendar', () => {
      const r = adicionarNo(base(), 'agendar', 0, 0);
      expect(r.erro).toContain('Já existe um bloco "Agendar"');
      expect(r.fluxo).toEqual(base());
    });

    it('recusa um segundo "Meus agendamentos"', () => {
      const r = adicionarNo(base(), 'meus', 0, 0);
      expect(r.erro).toContain('Já existe um bloco "Meus agendamentos"');
    });

    it('recusa passar de 30 nós', () => {
      let f = base();
      while (f.nos.length < LIMITE_NOS_FLUXO) f = adicionarNo(f, 'mensagem', 0, 0).fluxo;
      const r = adicionarNo(f, 'mensagem', 0, 0);
      expect(r.erro).toContain('no máximo 30 nós');
      expect(r.fluxo.nos.length).toBe(LIMITE_NOS_FLUXO);
    });

    it('não deixa posição negativa', () => {
      const r = adicionarNo(base(), 'mensagem', -5, -9);
      const novo = r.fluxo.nos.at(-1)!;
      expect(novo.x).toBe(0);
      expect(novo.y).toBe(0);
    });

    it('não muda o fluxo recebido', () => {
      const f = base();
      adicionarNo(f, 'mensagem', 0, 0);
      expect(f).toEqual(base());
    });
  });

  describe('removerNo', () => {
    it('recusa remover o início', () => {
      const r = removerNo(base(), 'menu-inicio');
      expect(r.erro).toContain('O início do fluxo não pode ser removido');
      expect(r.fluxo).toEqual(base());
    });

    it('limpa o destino de quem apontava: opção fica vazia e a validação aponta', () => {
      const r = removerNo(base(), 'agendar');
      const menu = r.fluxo.nos.find((n) => n.id === 'menu-inicio') as Extract<NoFluxo, { tipo: 'menu' }>;
      expect(menu.opcoes[0].destino).toBe('');
      expect(validarFluxo(r.fluxo).some((e) => e.includes('destino ausente'))).toBeTrue();
    });

    it('mensagem que apontava para o nó removido passa a terminar o atendimento', () => {
      const f = comMensagem(comMensagem(base(), 'msg-2'), 'msg-1', 'msg-2');
      const r = removerNo(f, 'msg-2');
      const msg = r.fluxo.nos.find((n) => n.id === 'msg-1') as Extract<NoFluxo, { tipo: 'mensagem' }>;
      expect(msg.destino).toBeNull();
      expect(validarFluxo(r.fluxo)).toEqual([]);
    });

    it('nó inexistente devolve erro', () => {
      expect(removerNo(base(), 'nao-existe').erro).toBe('Nó não encontrado.');
    });
  });

  describe('moverNo', () => {
    it('muda x e y e respeita o mínimo 0', () => {
      const r = moverNo(base(), 'agendar', -20, 150);
      const no = r.nos.find((n) => n.id === 'agendar')!;
      expect(no.x).toBe(0);
      expect(no.y).toBe(150);
    });

    it('ignora coordenada que não é número', () => {
      expect(moverNo(base(), 'agendar', NaN, 1)).toEqual(base());
    });
  });

  describe('ligar e desligar', () => {
    it('liga opção de menu a um nó', () => {
      const r = ligar(base(), 'menu-inicio', 1, 'agendar');
      const menu = r.fluxo.nos.find((n) => n.id === 'menu-inicio') as Extract<NoFluxo, { tipo: 'menu' }>;
      expect(menu.opcoes[1].destino).toBe('agendar');
    });

    it('recusa ligar um nó a si mesmo', () => {
      const f = comMensagem(base());
      expect(ligar(f, 'msg-1', null, 'msg-1').erro).toContain('não pode ligar nele mesmo');
    });

    it('recusa destino inexistente', () => {
      expect(ligar(base(), 'menu-inicio', 0, 'fantasma').erro).toBe('Destino não encontrado.');
    });

    it('recusa índice de opção fora da lista', () => {
      expect(ligar(base(), 'menu-inicio', 5, 'agendar').erro).toBe('Opção não encontrada.');
    });

    it('bloco pronto não tem saída: não liga nem desliga', () => {
      expect(ligar(base(), 'agendar', null, 'meus').erro).toContain('não tem saída');
      expect(desligar(base(), 'meus', null).erro).toContain('não tem saída');
    });

    it('mensagem recebe índice de opção: erro', () => {
      const f = comMensagem(base());
      expect(ligar(f, 'msg-1', 0, 'agendar').erro).toBe('Mensagem tem uma saída só.');
    });

    it('desligar opção de menu deixa destino vazio; mensagem vai a null', () => {
      const menuSem = desligar(base(), 'menu-inicio', 0).fluxo.nos[0] as Extract<NoFluxo, { tipo: 'menu' }>;
      expect(menuSem.opcoes[0].destino).toBe('');
      const f = comMensagem(base(), 'msg-1', 'meus');
      const msg = desligar(f, 'msg-1', null).fluxo.nos.find((n) => n.id === 'msg-1') as Extract<NoFluxo, { tipo: 'mensagem' }>;
      expect(msg.destino).toBeNull();
    });
  });

  describe('opções do menu', () => {
    it('adiciona opção até o limite de 9 e recusa a décima', () => {
      let f = base();
      while ((f.nos[0] as Extract<NoFluxo, { tipo: 'menu' }>).opcoes.length < 9) f = adicionarOpcao(f, 'menu-inicio').fluxo;
      const r = adicionarOpcao(f, 'menu-inicio');
      expect(r.erro).toContain('no máximo 9 opções');
      expect((r.fluxo.nos[0] as Extract<NoFluxo, { tipo: 'menu' }>).opcoes.length).toBe(9);
    });

    it('nova opção nasce ligada ao próprio menu (válida)', () => {
      const r = adicionarOpcao(base(), 'menu-inicio');
      const menu = r.fluxo.nos[0] as Extract<NoFluxo, { tipo: 'menu' }>;
      expect(menu.opcoes.at(-1)!.destino).toBe('menu-inicio');
      expect(validarFluxo(r.fluxo)).toEqual([]);
    });

    it('não adiciona opção em nó que não é menu', () => {
      expect(adicionarOpcao(base(), 'agendar').erro).toBe('Só menus têm opções.');
    });

    it('não deixa o menu ficar sem opção', () => {
      const r = removerOpcao(base(), 'menu-inicio', 0);
      expect((r.fluxo.nos[0] as Extract<NoFluxo, { tipo: 'menu' }>).opcoes.length).toBe(1);
      const unica = removerOpcao(r.fluxo, 'menu-inicio', 0);
      expect(unica.erro).toContain('pelo menos uma opção');
    });

    it('move opção para cima e para baixo; nas bordas não faz nada', () => {
      const r = moverOpcao(base(), 'menu-inicio', 1, 'cima');
      const op = (r.fluxo.nos[0] as Extract<NoFluxo, { tipo: 'menu' }>).opcoes;
      expect(op.map((o) => o.rotulo)).toEqual(['Meus agendamentos', 'Agendar']);
      const ok = moverOpcao(base(), 'menu-inicio', 0, 'cima');
      expect(ok.fluxo).toEqual(base());
      expect(ok.erro).toBeUndefined();
      expect(moverOpcao(base(), 'menu-inicio', 1, 'baixo').fluxo).toEqual(base());
    });

    it('rótulo com mais de 60 caracteres passa no editor e é apontado pela validação', () => {
      const r = editarRotulo(base(), 'menu-inicio', 0, 'x'.repeat(61));
      expect(validarFluxo(r.fluxo).some((e) => e.includes('passa de 60'))).toBeTrue();
    });
  });

  describe('textos', () => {
    it('edita texto de menu e de mensagem', () => {
      const r = editarTexto(base(), 'menu-inicio', 'Novo cabeçalho');
      expect((r.fluxo.nos[0] as { texto: string }).texto).toBe('Novo cabeçalho');
    });

    it('bloco pronto não tem texto livre', () => {
      expect(editarTexto(base(), 'agendar', 'x').erro).toContain('usa os textos dele');
    });

    it('texto de bloco: chave válida grava; valor vazio remove a chave (volta ao padrão)', () => {
      const grava = editarTextoBloco(base(), 'agendar', 'perguntaDia', 'Que dia você prefere?');
      expect((grava.fluxo.nos.find((n) => n.id === 'agendar') as { textos: object }).textos).toEqual({ perguntaDia: 'Que dia você prefere?' });
      const volta = editarTextoBloco(grava.fluxo, 'agendar', 'perguntaDia', '');
      expect((volta.fluxo.nos.find((n) => n.id === 'agendar') as { textos: object }).textos).toEqual({});
    });

    it('recusa chave que não existe no bloco', () => {
      expect(editarTextoBloco(base(), 'agendar', 'remarcarConfirma', 'x').erro).toContain('não é um texto do bloco Agendar');
      expect(editarTextoBloco(base(), 'meus', 'perguntaDia', 'x').erro).toContain('não é um texto do bloco Meus agendamentos');
    });

    it('recusa texto de bloco em menu', () => {
      expect(editarTextoBloco(base(), 'menu-inicio', 'perguntaDia', 'x').erro).toContain('Só os blocos prontos');
    });
  });

  describe('início', () => {
    it('define outro menu como início', () => {
      const f = adicionarNo(base(), 'menu', 0, 0).fluxo;
      const r = definirInicio(f, 'menu-1');
      expect(r.fluxo.inicio).toBe('menu-1');
      expect(validarFluxo(r.fluxo)).toEqual([]);
    });

    it('recusa mensagem ou bloco como início', () => {
      expect(definirInicio(base(), 'agendar').erro).toBe('O início do fluxo tem de ser um menu.');
      expect(definirInicio(comMensagem(base()), 'msg-1').erro).toBe('O início do fluxo tem de ser um menu.');
    });
  });
});
