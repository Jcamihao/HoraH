import { avisosFluxo, FLUXO_PADRAO, TEXTO_ATENDENTE_PADRAO, validarFluxo, type Fluxo, type NoFluxo } from '@hora-h/shared';

/** Fluxo mínimo válido: menu -> mensagem -> volta ao início, mais o bloco de agendar. */
function base(): Fluxo {
  return {
    versao: 1,
    inicio: 'm',
    nos: [
      { id: 'm', tipo: 'menu', x: 0, y: 0, texto: 'Oi {salao}', opcoes: [{ rotulo: 'Agendar', destino: 'a' }, { rotulo: 'Info', destino: 'i' }] },
      { id: 'i', tipo: 'mensagem', x: 0, y: 0, texto: 'Abrimos às 9h', destino: null },
      { id: 'a', tipo: 'agendar', x: 0, y: 0, textos: {} },
    ],
  };
}
const comNo = (f: Fluxo, no: NoFluxo): Fluxo => ({ ...f, nos: [...f.nos, no] });
const menu = (id: string, opcoes: { rotulo: string; destino: string }[], texto = 'Escolha') =>
  ({ id, tipo: 'menu' as const, x: 0, y: 0, texto, opcoes });
const erroSobre = (erros: string[], trecho: string) => erros.some((e) => e.includes(trecho));

describe('validarFluxo (fluxo do bot)', () => {
  it('aceita o fluxo mínimo', () => {
    expect(validarFluxo(base())).toEqual([]);
  });

  it('aceita o FLUXO_PADRAO sem erros nem avisos', () => {
    expect(validarFluxo(FLUXO_PADRAO)).toEqual([]);
    expect(avisosFluxo(FLUXO_PADRAO)).toEqual([]);
  });

  it('recusa o que não é objeto ou não tem lista de nós', () => {
    expect(validarFluxo(null)).toEqual(['O fluxo tem de ser um objeto.']);
    expect(validarFluxo('x')).toEqual(['O fluxo tem de ser um objeto.']);
    expect(validarFluxo({ versao: 1, inicio: 'm', nos: 'nope' })).toContain('Os nós do fluxo têm de ser uma lista.');
  });

  it('recusa versão desconhecida', () => {
    expect(erroSobre(validarFluxo({ ...base(), versao: 2 }), 'Versão do fluxo')).toBe(true);
  });

  it('recusa fluxo sem nós e com mais de 30', () => {
    expect(erroSobre(validarFluxo({ ...base(), nos: [] }), 'pelo menos um nó')).toBe(true);
    const muitos = Array.from({ length: 31 }, (_, i) => ({ id: `x${i}`, tipo: 'mensagem' as const, x: 0, y: 0, texto: 'oi', destino: null }));
    expect(erroSobre(validarFluxo({ ...base(), nos: muitos }), 'no máximo 30 nós')).toBe(true);
  });

  it('recusa id vazio ou repetido', () => {
    const f = base();
    f.nos[1].id = '';
    expect(erroSobre(validarFluxo(f), 'identificador inválido')).toBe(true);
    const g = base();
    g.nos[1].id = 'm';
    expect(erroSobre(validarFluxo(g), 'mais de um nó com este identificador')).toBe(true);
  });

  it('recusa posição que não é número finito', () => {
    const f = base();
    (f.nos[0] as { x: unknown }).x = Number.NaN;
    expect(erroSobre(validarFluxo(f), 'posição inválida')).toBe(true);
  });

  it('recusa tipo de nó desconhecido', () => {
    const f = base();
    (f.nos[1] as { tipo: string }).tipo = 'condicao';
    expect(erroSobre(validarFluxo(f), 'tipo de nó desconhecido')).toBe(true);
  });

  it('início precisa existir e ser menu', () => {
    expect(erroSobre(validarFluxo({ ...base(), inicio: 'nao-existe' }), 'O início do fluxo aponta para um nó que não existe')).toBe(true);
    expect(erroSobre(validarFluxo({ ...base(), inicio: 'i' }), 'O início do fluxo tem de ser um menu')).toBe(true);
  });

  it('todo destino tem de existir (opção de menu e destino de mensagem)', () => {
    const f = base();
    (f.nos[0] as { opcoes: { destino: string }[] }).opcoes[0].destino = 'fantasma';
    expect(erroSobre(validarFluxo(f), 'liga para um nó que não existe ("fantasma")')).toBe(true);
    const g = base();
    (g.nos[1] as { destino: string | null }).destino = 'fantasma';
    expect(erroSobre(validarFluxo(g), 'liga para um nó que não existe ("fantasma")')).toBe(true);
  });

  it('menu precisa de 1 a 9 opções', () => {
    expect(erroSobre(validarFluxo(comNo(base(), menu('z', []))), 'de 1 a 9 opções')).toBe(true);
    const dez = Array.from({ length: 10 }, (_, i) => ({ rotulo: `Op ${i}`, destino: 'i' }));
    expect(erroSobre(validarFluxo(comNo(base(), menu('z', dez))), 'de 1 a 9 opções')).toBe(true);
    const nove = Array.from({ length: 9 }, (_, i) => ({ rotulo: `Op ${i}`, destino: 'i' }));
    expect(validarFluxo(comNo(base(), menu('z', nove)))).toEqual([]);
  });

  it('rótulo de opção: 1 a 60 caracteres', () => {
    expect(erroSobre(validarFluxo(comNo(base(), menu('z', [{ rotulo: '  ', destino: 'i' }]))), 'o rótulo não pode ficar vazio')).toBe(true);
    expect(erroSobre(validarFluxo(comNo(base(), menu('z', [{ rotulo: 'a'.repeat(61), destino: 'i' }]))), 'passa de 60 caracteres')).toBe(true);
    expect(validarFluxo(comNo(base(), menu('z', [{ rotulo: 'a'.repeat(60), destino: 'i' }])))).toEqual([]);
  });

  it('texto de menu e de mensagem: 1 a 800 caracteres', () => {
    expect(erroSobre(validarFluxo(comNo(base(), menu('z', [{ rotulo: 'a', destino: 'i' }], ''))), 'não pode ficar vazio')).toBe(true);
    expect(erroSobre(validarFluxo(comNo(base(), menu('z', [{ rotulo: 'a', destino: 'i' }], 'a'.repeat(801)))), 'passa de 800 caracteres')).toBe(true);
    const msgLonga = { id: 'z', tipo: 'mensagem' as const, x: 0, y: 0, texto: 'a'.repeat(801), destino: null };
    expect(erroSobre(validarFluxo(comNo(base(), msgLonga)), 'passa de 800 caracteres')).toBe(true);
  });

  it('variável desconhecida é recusada; variáveis conhecidas passam', () => {
    const ruim = comNo(base(), menu('z', [{ rotulo: 'a', destino: 'i' }], 'Oi {nome_do_cliente}'));
    expect(erroSobre(validarFluxo(ruim), 'variável desconhecida {nome_do_cliente}')).toBe(true);
    const boa = comNo(base(), menu('z', [{ rotulo: 'a', destino: 'i' }], 'Oi {salao}, {nome}, {profissional}, {servico}, {quando}, {preco}'));
    expect(validarFluxo(boa)).toEqual([]);
  });

  it('mensagens ligadas em ciclo sem menu são recusadas; ciclo que passa por menu é aceito', () => {
    const f: Fluxo = {
      ...base(),
      nos: [
        ...base().nos,
        { id: 'c1', tipo: 'mensagem', x: 0, y: 0, texto: 'a', destino: 'c2' },
        { id: 'c2', tipo: 'mensagem', x: 0, y: 0, texto: 'b', destino: 'c1' },
      ],
    };
    expect(erroSobre(validarFluxo(f), 'ciclo sem passar por um menu')).toBe(true);
    const ok: Fluxo = {
      ...base(),
      nos: [
        ...base().nos,
        { id: 'c1', tipo: 'mensagem', x: 0, y: 0, texto: 'a', destino: 'm' },
      ],
    };
    expect(validarFluxo(ok)).toEqual([]);
  });

  it('só um bloco agendar e um meus', () => {
    expect(erroSobre(validarFluxo(comNo(base(), { id: 'a2', tipo: 'agendar', x: 0, y: 0, textos: {} })), 'Só pode haver um bloco "Agendar"')).toBe(true);
    expect(erroSobre(validarFluxo(comNo(base(), { id: 'me1', tipo: 'meus', x: 0, y: 0, textos: {} })), 'Meus agendamentos')).toBe(false);
    expect(erroSobre(validarFluxo(comNo(comNo(base(), { id: 'me1', tipo: 'meus', x: 0, y: 0, textos: {} }), { id: 'me2', tipo: 'meus', x: 0, y: 0, textos: {} })), 'Só pode haver um bloco "Meus agendamentos"')).toBe(true);
  });

  it('textos de bloco: só chaves conhecidas, string, até 800, variável conhecida; vazio vale como padrão', () => {
    const f = base();
    (f.nos[2] as unknown as { textos: Record<string, unknown> }).textos = { chaveInventada: 'x' };
    expect(erroSobre(validarFluxo(f), 'texto "chaveInventada" não existe neste bloco')).toBe(true);
    const g = base();
    (g.nos[2] as unknown as { textos: Record<string, unknown> }).textos = { perguntaDia: 42 };
    expect(erroSobre(validarFluxo(g), 'o texto é obrigatório')).toBe(true);
    const h = base();
    (h.nos[2] as unknown as { textos: Record<string, unknown> }).textos = { perguntaDia: '{xyz}' };
    expect(erroSobre(validarFluxo(h), 'variável desconhecida {xyz}')).toBe(true);
    const k = base();
    (k.nos[2] as unknown as { textos: Record<string, unknown> }).textos = { perguntaDia: '' };
    expect(validarFluxo(k)).toEqual([]);
  });

  it('bloco meus aceita as próprias chaves e recusa as de agendar', () => {
    const f = comNo(base(), { id: 'me', tipo: 'meus', x: 0, y: 0, textos: { cancelado: 'Feito.', remarcarConfirma: 'Remarcar para {quando}?' } });
    expect(validarFluxo(f)).toEqual([]);
    const g = comNo(base(), { id: 'me', tipo: 'meus', x: 0, y: 0, textos: { perguntaDia: 'Qual dia?' } } as NoFluxo);
    expect(erroSobre(validarFluxo(g), 'texto "perguntaDia" não existe neste bloco')).toBe(true);
  });

  it('mensagem: destino é texto ou null; número é recusado', () => {
    const f = base();
    (f.nos[1] as unknown as { destino: unknown }).destino = 7;
    expect(erroSobre(validarFluxo(f), 'destino inválido')).toBe(true);
  });

  it('nó inacessível é aviso, não erro', () => {
    const f = comNo(base(), { id: 'orfao', tipo: 'mensagem', x: 0, y: 0, texto: 'ninguém vê', destino: null });
    expect(validarFluxo(f)).toEqual([]);
    expect(avisosFluxo(f)).toEqual(['Nó "orfao" não é alcançado a partir do início: o cliente nunca vai vê-lo.']);
  });

  it('não lança com lixo de entrada', () => {
    expect(() => validarFluxo({ versao: 1, inicio: 'm', nos: [null, 3, [], { tipo: 'menu' }] })).not.toThrow();
    expect(validarFluxo({ versao: 1, inicio: 'm', nos: [null] })).toContain('Nó 1: formato inválido.');
  });

  it('recusa campos desconhecidos na raiz, no nó, na opção e nos textos (o que passa é o que fica salvo)', () => {
    expect(erroSobre(validarFluxo({ ...base(), estabelecimentoId: 'outro' }), 'campo "estabelecimentoId" não existe')).toBe(true);
    const f = base();
    (f.nos[1] as unknown as Record<string, unknown>)['estabelecimentoId'] = 'outro';
    expect(erroSobre(validarFluxo(f), 'campo "estabelecimentoId" não existe')).toBe(true);
    const g = base();
    (g.nos[2] as unknown as Record<string, unknown>)['destino'] = 'm'; // agendar não tem destino
    expect(erroSobre(validarFluxo(g), 'campo "destino" não existe')).toBe(true);
    const h = base();
    (h.nos[0] as unknown as { opcoes: Record<string, unknown>[] }).opcoes[0]['extra'] = 1;
    expect(erroSobre(validarFluxo(h), 'opção 1: campo "extra" não existe')).toBe(true);
  });

  it('recusa __proto__ e constructor como chave (JSON.parse cria __proto__ como chave própria)', () => {
    const bruto = JSON.stringify(base()).replace('"versao":1', '"__proto__":{"x":1},"constructor":{},"versao":1');
    const erros = validarFluxo(JSON.parse(bruto));
    expect(erroSobre(erros, 'campo "__proto__" não existe')).toBe(true);
    expect(erroSobre(erros, 'campo "constructor" não existe')).toBe(true);
    const g = base();
    (g.nos[2] as unknown as { textos: unknown }).textos = JSON.parse('{"__proto__":"x"}');
    expect(erroSobre(validarFluxo(g), 'texto "__proto__" não existe neste bloco')).toBe(true);
    expect(({} as Record<string, unknown>)['x']).toBeUndefined(); // nada vazou para Object.prototype
  });

  it('passou de 30 nós: devolve só o erro do limite, sem varrer o resto', () => {
    const muitos = Array.from({ length: 5000 }, () => 'lixo');
    expect(validarFluxo({ versao: 1, inicio: 'm', nos: muitos })).toEqual(['O fluxo pode ter no máximo 30 nós.']);
  });

  it('exatamente 30 nós passa', () => {
    const msgs = Array.from({ length: 29 }, (_, i) => ({ id: `x${i}`, tipo: 'mensagem' as const, x: 0, y: 0, texto: 'oi', destino: null }));
    expect(validarFluxo({ versao: 1, inicio: 'm', nos: [base().nos[0], ...msgs] } as Fluxo).filter((e) => !e.includes('liga para'))).toEqual([]);
  });

  it('mensagem de erro não repete texto gigante vindo de fora', () => {
    const f = base();
    (f.nos[0] as { opcoes: { destino: string }[] }).opcoes[0].destino = 'z'.repeat(5000);
    const erros = validarFluxo(f);
    expect(erros.every((e) => e.length < 300)).toBe(true);
  });

  it('o bloco meus tem o texto de "manter o horário" (frase fixa do bot de hoje)', () => {
    const f = comNo(base(), { id: 'me', tipo: 'meus', x: 0, y: 0, textos: { remarcarMantido: 'Mantido.' } });
    expect(validarFluxo(f)).toEqual([]);
  });

  describe('nó atendente (pedido de atendente humano)', () => {
    const atendente = (id = 'h', texto = TEXTO_ATENDENTE_PADRAO) => ({ id, tipo: 'atendente' as const, x: 0, y: 0, texto });
    const comAtendente = (): Fluxo => comNo(base(), atendente());

    it('aceita o nó, o texto padrão e menu ligando para ele', () => {
      expect(validarFluxo(comAtendente())).toEqual([]);
      const f = comNo(base(), atendente());
      (f.nos[0] as { opcoes: { rotulo: string; destino: string }[] }).opcoes.push({ rotulo: 'Atendente', destino: 'h' });
      expect(validarFluxo(f)).toEqual([]);
      expect(avisosFluxo(f)).toEqual([]);
    });

    it('um só nó atendente', () => {
      const f = comNo(comAtendente(), atendente('h2'));
      expect(erroSobre(validarFluxo(f), 'Só pode haver um nó "Falar com atendente"')).toBe(true);
    });

    it('texto obrigatório, não vazio, até 800 caracteres, mesmas variáveis', () => {
      expect(erroSobre(validarFluxo(comNo(base(), atendente('h', ''))), 'não pode ficar vazio')).toBe(true);
      expect(erroSobre(validarFluxo(comNo(base(), atendente('h', '   '))), 'não pode ficar vazio')).toBe(true);
      expect(erroSobre(validarFluxo(comNo(base(), atendente('h', 'a'.repeat(801)))), 'passa de 800')).toBe(true);
      expect(erroSobre(validarFluxo(comNo(base(), atendente('h', 'Oi {nome_x}'))), 'variável desconhecida {nome_x}')).toBe(true);
      expect(validarFluxo(comNo(base(), atendente('h', 'Oi {salao} {nome}')))).toEqual([]);
      const semTexto = { id: 'h', tipo: 'atendente', x: 0, y: 0 } as unknown as NoFluxo;
      expect(erroSobre(validarFluxo(comNo(base(), semTexto)), 'o texto é obrigatório')).toBe(true);
    });

    it('recusa campos extras (não liga para nada)', () => {
      const f = comNo(base(), { ...atendente(), destino: 'i' } as unknown as NoFluxo);
      expect(erroSobre(validarFluxo(f), 'campo "destino" não existe')).toBe(true);
      const g = comNo(base(), { ...atendente(), textos: {} } as unknown as NoFluxo);
      expect(erroSobre(validarFluxo(g), 'campo "textos" não existe')).toBe(true);
    });

    it('destino de mensagem para o atendente é válido; destino inexistente continua erro', () => {
      const f = comNo(base(), atendente());
      (f.nos[1] as { destino: string | null }).destino = 'h';
      expect(validarFluxo(f)).toEqual([]);
      (f.nos[1] as { destino: string | null }).destino = 'nao-existe';
      expect(erroSobre(validarFluxo(f), 'liga para um nó que não existe')).toBe(true);
    });

    it('o padrão continua sem o nó e idêntico ao bot de antes da tela', () => {
      expect(FLUXO_PADRAO.nos.some((n) => n.tipo === 'atendente')).toBe(false);
      expect(JSON.stringify(FLUXO_PADRAO)).toBe(JSON.stringify({
        versao: 1,
        inicio: 'menu-inicio',
        nos: [
          {
            id: 'menu-inicio', tipo: 'menu', x: 40, y: 80, texto: 'Olá! Sou o assistente de agendamento de {salao}. Responda com o número da opção:',
            opcoes: [{ rotulo: 'Agendar', destino: 'agendar' }, { rotulo: 'Meus agendamentos', destino: 'meus' }],
          },
          { id: 'agendar', tipo: 'agendar', x: 380, y: 40, textos: {} },
          { id: 'meus', tipo: 'meus', x: 380, y: 240, textos: {} },
        ],
      }));
    });
  });
});
