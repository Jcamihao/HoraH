import { FLUXO_PADRAO, type NoFluxo } from '@hora-h/shared';
import {
  ALTURA_OPCAO_CARTAO,
  ALVO_SAIDA,
  LARGURA_CARTAO,
  caminhoLigacao,
  cartaoEmPonto,
  deslocamentoDaSeta,
  houveArrasto,
  limitarCoordenada,
  limitesDoCanvas,
  ligacoesDoFluxo,
  pontoDeEntrada,
  pontoDeSaida,
  posicaoArrastada,
  saidasDoNo,
  tamanhoDoCartao,
} from './fluxo-layout';

const menu = (opcoes: number, x = 0, y = 0): NoFluxo => ({
  id: 'm',
  tipo: 'menu',
  x,
  y,
  texto: 't',
  opcoes: Array.from({ length: opcoes }, (_, i) => ({ rotulo: `o${i}`, destino: 'x' })),
});

describe('fluxo-layout', () => {
  it('alvo do pontinho de saída tem 44 px e cabe na linha da opção (alvos vizinhos não se sobrepõem)', () => {
    expect(ALVO_SAIDA).toBeGreaterThanOrEqual(44);
    expect(ALVO_SAIDA).toBeLessThanOrEqual(ALTURA_OPCAO_CARTAO);
  });

  it('menu cresce uma linha por opção; com 9 opções fica mais alto', () => {
    expect(tamanhoDoCartao(menu(1)).altura).toBe(56 + ALTURA_OPCAO_CARTAO);
    expect(tamanhoDoCartao(menu(9)).altura).toBe(56 + ALTURA_OPCAO_CARTAO * 9);
    expect(tamanhoDoCartao(menu(9)).largura).toBe(LARGURA_CARTAO);
  });

  it('mensagem e blocos prontos têm corpo fixo', () => {
    const msg: NoFluxo = { id: 'a', tipo: 'mensagem', x: 0, y: 0, texto: 't', destino: null };
    const agendar: NoFluxo = { id: 'b', tipo: 'agendar', x: 0, y: 0, textos: {} };
    expect(tamanhoDoCartao(msg).altura).toBe(112);
    expect(tamanhoDoCartao(agendar).altura).toBe(112);
  });

  it('ponto de saída da opção fica na linha dela, na borda direita', () => {
    const no = menu(3, 100, 200);
    expect(pontoDeSaida(no, 0)).toEqual({ x: 100 + LARGURA_CARTAO, y: 200 + 56 + ALTURA_OPCAO_CARTAO / 2 });
    expect(pontoDeSaida(no, 2)).toEqual({ x: 100 + LARGURA_CARTAO, y: 200 + 56 + ALTURA_OPCAO_CARTAO * 2 + ALTURA_OPCAO_CARTAO / 2 });
  });

  it('mensagem sai pelo meio do cartão', () => {
    const msg: NoFluxo = { id: 'a', tipo: 'mensagem', x: 10, y: 20, texto: 't', destino: null };
    expect(pontoDeSaida(msg, null)).toEqual({ x: 10 + LARGURA_CARTAO, y: 20 + 56 });
  });

  it('ponto de entrada fica na borda esquerda, no cabeçalho', () => {
    expect(pontoDeEntrada(menu(1, 50, 60))).toEqual({ x: 50, y: 60 + 28 });
  });

  it('caminho é uma curva cúbica que começa e termina nos pontos', () => {
    const d = caminhoLigacao({ x: 0, y: 0 }, { x: 400, y: 100 });
    expect(d.startsWith('M 0 0 C ')).toBeTrue();
    expect(d.endsWith(' 400 100')).toBeTrue();
  });

  it('ligação curta (ou para trás) ainda tem recuo mínimo de 40', () => {
    expect(caminhoLigacao({ x: 0, y: 0 }, { x: 10, y: 0 })).toBe('M 0 0 C 40 0, -30 0, 10 0');
  });

  it('canvas cobre os cartões com margem e nunca fica menor que 960x600', () => {
    expect(limitesDoCanvas([])).toEqual({ largura: 960, altura: 600 });
    const longe: NoFluxo[] = [FLUXO_PADRAO.nos[0], { id: 'z', tipo: 'mensagem', x: 2000, y: 1500, texto: 't', destino: null }];
    const t = limitesDoCanvas(longe);
    expect(t.largura).toBe(2000 + LARGURA_CARTAO + 120);
    expect(t.altura).toBe(1500 + 112 + 120);
  });

  it('coordenada vira inteiro não negativo; lixo vira 0', () => {
    expect(limitarCoordenada(-3.4)).toBe(0);
    expect(limitarCoordenada(12.6)).toBe(13);
    expect(limitarCoordenada(NaN)).toBe(0);
    expect(limitarCoordenada(Infinity)).toBe(0);
  });
});

describe('fluxo-layout: interação', () => {
  const msg = (id: string, x: number, y: number, destino: string | null = null): NoFluxo => ({
    id,
    tipo: 'mensagem',
    x,
    y,
    texto: 't',
    destino,
  });

  it('posição arrastada soma o delta e não fica negativa', () => {
    expect(posicaoArrastada(100, 50, 20, -10)).toEqual({ x: 120, y: 40 });
    expect(posicaoArrastada(10, 10, -50, -50)).toEqual({ x: 0, y: 0 });
    expect(posicaoArrastada(10, 10, 3.6, NaN)).toEqual({ x: 14, y: 0 });
  });

  it('setas movem 8 px; outras teclas não movem', () => {
    expect(deslocamentoDaSeta('ArrowLeft')).toEqual({ x: -8, y: 0 });
    expect(deslocamentoDaSeta('ArrowRight')).toEqual({ x: 8, y: 0 });
    expect(deslocamentoDaSeta('ArrowUp')).toEqual({ x: 0, y: -8 });
    expect(deslocamentoDaSeta('ArrowDown')).toEqual({ x: 0, y: 8 });
    expect(deslocamentoDaSeta('a')).toBeNull();
  });

  it('movimento de até 4 px é clique; mais que isso é arrasto', () => {
    expect(houveArrasto(3, -4)).toBeFalse();
    expect(houveArrasto(5, 0)).toBeTrue();
    expect(houveArrasto(0, -5)).toBeTrue();
  });

  it('acha o cartão sob o ponto; fora de todos devolve null', () => {
    const nos = [msg('a', 0, 0), msg('b', 300, 0)];
    expect(cartaoEmPonto(nos, { x: 310, y: 60 })?.id).toBe('b');
    expect(cartaoEmPonto(nos, { x: 100, y: 500 })).toBeNull();
  });

  it('cartão sobreposto: o desenhado por último ganha', () => {
    const nos = [msg('a', 0, 0), msg('b', 0, 0)];
    expect(cartaoEmPonto(nos, { x: 10, y: 10 })?.id).toBe('b');
  });

  it('saídas: uma por opção do menu; mensagem tem uma; blocos não têm', () => {
    const menu: NoFluxo = { id: 'm', tipo: 'menu', x: 0, y: 0, texto: 't', opcoes: [{ rotulo: 'a', destino: 'x' }, { rotulo: 'b', destino: '' }] };
    expect(saidasDoNo(menu)).toEqual([
      { indice: 0, destino: 'x' },
      { indice: 1, destino: null },
    ]);
    expect(saidasDoNo(msg('a', 0, 0, 'b'))).toEqual([{ indice: null, destino: 'b' }]);
    expect(saidasDoNo({ id: 'g', tipo: 'agendar', x: 0, y: 0, textos: {} })).toEqual([]);
  });

  it('ligações: uma por saída com destino existente; destino vazio ou sumido não gera linha', () => {
    const menu: NoFluxo = {
      id: 'm',
      tipo: 'menu',
      x: 0,
      y: 0,
      texto: 't',
      opcoes: [{ rotulo: 'a', destino: 'b' }, { rotulo: 'c', destino: 'nao-existe' }, { rotulo: 'd', destino: '' }],
    };
    const ligacoes = ligacoesDoFluxo([menu, msg('b', 400, 0, 'm'), msg('solto', 0, 300, 'sumiu')]);
    expect(ligacoes.map((l) => l.chave)).toEqual(['m#0', 'b#msg']);
    expect(ligacoes[0].destinoId).toBe('b');
    expect(ligacoes[0].caminho.startsWith(`M ${LARGURA_CARTAO} ${56 + ALTURA_OPCAO_CARTAO / 2} C `)).toBeTrue();
  });

  it('blocos prontos não geram ligação de saída', () => {
    expect(ligacoesDoFluxo([{ id: 'g', tipo: 'agendar', x: 0, y: 0, textos: {} }, msg('a', 0, 0, 'g')])).toEqual([
      jasmine.objectContaining({ origemId: 'a', destinoId: 'g' }),
    ]);
  });
});

describe('fluxo-layout: atendente', () => {
  const atendente: NoFluxo = { id: 'at', tipo: 'atendente', x: 100, y: 50, texto: 'Chamando' };
  const mensagem: NoFluxo = { id: 'msg', tipo: 'mensagem', x: 0, y: 0, texto: 'Oi', destino: 'at' };

  it('cartão do atendente tem as mesmas dimensões do bloco pronto (cabeçalho + corpo fixo)', () => {
    expect(tamanhoDoCartao(atendente)).toEqual(tamanhoDoCartao({ id: 'a', tipo: 'agendar', x: 0, y: 0, textos: {} }));
    expect(tamanhoDoCartao(atendente).largura).toBe(LARGURA_CARTAO);
  });

  it('não tem nenhum ponto de saída nem aresta saindo dele', () => {
    expect(saidasDoNo(atendente)).toEqual([]);
    const f = [mensagem, atendente];
    expect(ligacoesDoFluxo(f).filter((l) => l.origemId === 'at')).toEqual([]);
    expect(ligacoesDoFluxo(f)).toEqual([jasmine.objectContaining({ origemId: 'msg', destinoId: 'at' })]);
  });
});
