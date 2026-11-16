import { FLUXO_PADRAO, type Fluxo, type NoFluxo } from '@hora-h/shared';
import {
  MARCADOR_AGENDAR,
  MARCADOR_ATENDENTE,
  MARCADOR_MEUS,
  NAO_ENTENDI,
  interpolar,
  interpolarSalao,
  iniciar,
  responder,
  type EstadoSimulador,
} from './fluxo-simulador';

const SALAO = 'Salão da Ana';

function estadoDe(fluxo: Fluxo): EstadoSimulador {
  return iniciar(fluxo, SALAO).estado;
}

/** Fluxo com menu inicial, opção 3 de mensagem livre que volta ao início e um submenu. */
function fluxoComMensagem(): Fluxo {
  const f = structuredClone(FLUXO_PADRAO);
  f.nos.push(
    { id: 'msg', tipo: 'mensagem', x: 0, y: 0, texto: 'Estamos abertos de seg a sáb.', destino: null },
    { id: 'sub', tipo: 'menu', x: 0, y: 0, texto: 'Qual pagamento?', opcoes: [{ rotulo: 'Pix', destino: 'msg' }, { rotulo: 'Cartão', destino: 'msg' }] },
  );
  (f.nos[0] as Extract<NoFluxo, { tipo: 'menu' }>).opcoes.push({ rotulo: 'Horário', destino: 'msg' });
  (f.nos[0] as Extract<NoFluxo, { tipo: 'menu' }>).opcoes.push({ rotulo: 'Pagamento', destino: 'sub' });
  return f;
}

describe('fluxo-simulador', () => {
  describe('interpolar', () => {
    it('troca {salao} pelo nome e as outras variáveis por exemplo fixo', () => {
      expect(interpolar('Oi, {nome}, bem-vinda ao {salao}. {servico} com {profissional} {quando} {preco}', SALAO)).toBe(
        'Oi, Ana, bem-vinda ao Salão da Ana. Corte com Juliana quarta, 4 de nov às 14:00 R$ 60,00',
      );
    });

    it('variável fora da lista vira vazio e nunca fica crua', () => {
      expect(interpolar('x {fantasia} y', SALAO)).toBe('x  y');
    });

    it('nome de propriedade do objeto (constructor) não vaza', () => {
      expect(interpolar('{constructor}', SALAO)).toBe('');
    });
  });

  describe('iniciar', () => {
    it('mostra o menu padrão com "1) Agendar" e "2) Meus agendamentos"', () => {
      const r = iniciar(structuredClone(FLUXO_PADRAO), SALAO);
      expect(r.baloes).toEqual([
        {
          de: 'bot',
          texto: 'Olá! Sou o assistente de agendamento de Salão da Ana. Responda com o número da opção:\n\n1) Agendar\n2) Meus agendamentos',
        },
      ]);
      expect(r.estado.no).toBe('menu-inicio');
    });
  });

  describe('responder', () => {
    it('"1" no padrão abre o bloco de agendamento e volta ao menu', () => {
      const r = responder(estadoDe(structuredClone(FLUXO_PADRAO)), '1');
      expect(r.baloes[0]).toEqual({ de: 'cliente', texto: '1' });
      expect(r.baloes[1].texto).toBe(`${MARCADOR_AGENDAR}\n\nOlá! Sou o assistente de agendamento de Salão da Ana. Responda com o número da opção:\n\n1) Agendar\n2) Meus agendamentos`);
      expect(r.estado.no).toBe('menu-inicio');
    });

    it('"2" no padrão abre o bloco de meus agendamentos', () => {
      const r = responder(estadoDe(structuredClone(FLUXO_PADRAO)), '2');
      expect(r.baloes[1].texto.startsWith(MARCADOR_MEUS)).toBeTrue();
    });

    it('número fora da lista responde "Não entendi." e repete o menu', () => {
      const r = responder(estadoDe(structuredClone(FLUXO_PADRAO)), '9');
      expect(r.baloes[1].texto.startsWith(`${NAO_ENTENDI} Olá!`)).toBeTrue();
    });

    it('texto que não é número também é "Não entendi."', () => {
      const r = responder(estadoDe(structuredClone(FLUXO_PADRAO)), 'quero marcar');
      expect(r.baloes[1].texto.startsWith(NAO_ENTENDI)).toBeTrue();
    });

    it('opção 3 de resposta fixa mostra a mensagem e o menu na mesma resposta', () => {
      const r = responder(estadoDe(fluxoComMensagem()), '3');
      expect(r.baloes[1].texto.startsWith('Estamos abertos de seg a sáb.\n\nOlá!')).toBeTrue();
      expect(r.estado.no).toBe('menu-inicio');
    });

    it('submenu: abre o submenu e a resposta dele leva à mensagem', () => {
      const f = fluxoComMensagem();
      const sub = responder(estadoDe(f), '4');
      expect(sub.baloes[1].texto).toBe('Qual pagamento?\n\n1) Pix\n2) Cartão');
      expect(sub.estado.no).toBe('sub');
      const fim = responder(sub.estado, '1');
      expect(fim.baloes[1].texto.startsWith('Estamos abertos de seg a sáb.')).toBeTrue();
    });

    it('"0" num submenu volta ao início', () => {
      const sub = responder(estadoDe(fluxoComMensagem()), '4');
      const volta = responder(sub.estado, '0');
      expect(volta.estado.no).toBe('menu-inicio');
      expect(volta.baloes[1].texto.startsWith('Olá!')).toBeTrue();
    });

    it('"0" e "voltar" no próprio menu inicial não são opção: "Não entendi." como o motor', () => {
      const estado = estadoDe(structuredClone(FLUXO_PADRAO));
      expect(responder(estado, '0').baloes[1].texto.startsWith(`${NAO_ENTENDI} Olá!`)).toBeTrue();
      expect(responder(estado, 'voltar').baloes[1].texto.startsWith(NAO_ENTENDI)).toBeTrue();
    });

    it('palavras de início ignoram acento ("Início", "começar") como o motor', () => {
      const sub = responder(estadoDe(fluxoComMensagem()), '4');
      for (const palavra of ['Início', 'COMEÇAR', 'recomeçar']) {
        expect(responder(sub.estado, palavra).estado.no).toBe('menu-inicio');
      }
    });

    it('só um dígito de 1 a 9 vale como opção ("01" e "1.0" não)', () => {
      const estado = estadoDe(structuredClone(FLUXO_PADRAO));
      expect(responder(estado, '01').baloes[1].texto.startsWith(NAO_ENTENDI)).toBeTrue();
      expect(responder(estado, '1.0').baloes[1].texto.startsWith(NAO_ENTENDI)).toBeTrue();
    });

    it('"voltar", "menu", "inicio", "comecar" e "recomecar" voltam ao início, sem diferença de caixa', () => {
      const sub = responder(estadoDe(fluxoComMensagem()), '4');
      for (const palavra of ['voltar', 'MENU', ' Inicio ', 'comecar', 'recomecar']) {
        const r = responder(sub.estado, palavra);
        expect(r.estado.no).toBe('menu-inicio');
      }
    });

    it('mensagem com destino null volta ao início', () => {
      const f = fluxoComMensagem();
      const msg = f.nos.find((n) => n.id === 'msg') as Extract<NoFluxo, { tipo: 'mensagem' }>;
      msg.destino = null;
      const r = responder(estadoDe(f), '3');
      expect(r.estado.no).toBe('menu-inicio');
    });

    it('entrada vazia não gera balões', () => {
      const estado = estadoDe(structuredClone(FLUXO_PADRAO));
      expect(responder(estado, '   ').baloes).toEqual([]);
    });

    it('cliente acha o nó removido: recomeça pelo início', () => {
      const estado: EstadoSimulador = { ...estadoDe(fluxoComMensagem()), no: 'nao-existe' };
      const r = responder(estado, '1');
      expect(r.baloes[1].texto.startsWith(MARCADOR_AGENDAR)).toBeTrue();
      expect(r.estado.no).toBe('menu-inicio');
    });

    it('opção sem destino (vazio) cai no início, como o motor cai no padrão', () => {
      const f = fluxoComMensagem();
      (f.nos[0] as Extract<NoFluxo, { tipo: 'menu' }>).opcoes[2].destino = '';
      const r = responder(estadoDe(f), '3');
      expect(r.estado.no).toBe('menu-inicio');
    });

    it('ciclo só de mensagens não gira: para no limite de passos e volta ao início', () => {
      const f: Fluxo = {
        versao: 1,
        inicio: 'menu-inicio',
        nos: [
          { id: 'menu-inicio', tipo: 'menu', x: 0, y: 0, texto: 'Oi', opcoes: [{ rotulo: 'A', destino: 'a' }] },
          { id: 'a', tipo: 'mensagem', x: 0, y: 0, texto: 'A', destino: 'b' },
          { id: 'b', tipo: 'mensagem', x: 0, y: 0, texto: 'B', destino: 'a' },
        ],
      };
      const r = responder(estadoDe(f), '1');
      expect(r.estado.no).toBe('menu-inicio');
      expect(r.baloes[1].texto).toContain('Oi');
    });
  });
});

/** Padrão + opção 3 leva direto ao atendente; opção 4 passa por uma mensagem antes do atendente. */
function fluxoComAtendente(): Fluxo {
  const f = structuredClone(FLUXO_PADRAO);
  const menu = f.nos[0] as Extract<NoFluxo, { tipo: 'menu' }>;
  menu.opcoes.push({ rotulo: 'Falar com alguém', destino: 'at' }, { rotulo: 'Pedir ajuda', destino: 'msg-antes' });
  f.nos.push(
    { id: 'at', tipo: 'atendente', x: 0, y: 0, texto: 'Certo, {salao}! Vou chamar {nome}.' },
    { id: 'msg-antes', tipo: 'mensagem', x: 0, y: 0, texto: 'Já aviso a equipe.', destino: 'at' },
  );
  return f;
}

describe('fluxo-simulador: atendente', () => {
  it('interpolarSalao troca só {salao}; as demais variáveis viram vazio', () => {
    expect(interpolarSalao('Oi {salao}, {nome} {quando}', SALAO)).toBe('Oi Salão da Ana,  ');
  });

  it('opção que leva ao atendente mostra o texto (só {salao}) e a linha de silêncio', () => {
    const r = responder(estadoDe(fluxoComAtendente()), '3');
    expect(r.baloes[1].texto).toBe(`Certo, Salão da Ana! Vou chamar .\n\n${MARCADOR_ATENDENTE}`);
    expect(r.estado.calado).toBeTrue();
  });

  it('menu → mensagem → atendente sai numa só resposta do bot, sem menu no fim', () => {
    const r = responder(estadoDe(fluxoComAtendente()), '4');
    expect(r.baloes.length).toBe(2);
    expect(r.baloes[1].texto).toBe(`Já aviso a equipe.\n\nCerto, Salão da Ana! Vou chamar .\n\n${MARCADOR_ATENDENTE}`);
    expect(r.baloes[1].texto).not.toContain('Responda com o número');
  });

  it('depois do atendente o bot fica calado: mensagens do cliente só aparecem, sem resposta', () => {
    const r1 = responder(estadoDe(fluxoComAtendente()), '3');
    const r2 = responder(r1.estado, '1');
    const r3 = responder(r2.estado, 'menu');
    expect(r2.baloes).toEqual([{ de: 'cliente', texto: '1' }]);
    expect(r3.baloes).toEqual([{ de: 'cliente', texto: 'menu' }]);
    expect(r3.estado.calado).toBeTrue();
  });

  it('calado: 0, voltar, início e recomeçar também não respondem', () => {
    let e = responder(estadoDe(fluxoComAtendente()), '3').estado;
    for (const entrada of ['0', 'voltar', 'Início', 'recomecar', 'comecar', 'foo']) {
      const r = responder(e, entrada);
      expect(r.baloes).toEqual([{ de: 'cliente', texto: entrada }]);
      e = r.estado;
      expect(e.calado).toBeTrue();
    }
  });

  it('recomeçar (iniciar de novo) tira o silêncio e volta ao menu', () => {
    const r = iniciar(fluxoComAtendente(), SALAO);
    expect(r.estado.calado).toBeFalse();
    expect(responder(r.estado, '1').baloes[1].texto.startsWith(MARCADOR_AGENDAR)).toBeTrue();
  });

  it('fluxo padrão nunca fica calado', () => {
    expect(iniciar(structuredClone(FLUXO_PADRAO), SALAO).estado.calado).toBeFalse();
    expect(responder(estadoDe(structuredClone(FLUXO_PADRAO)), '9').estado.calado).toBeFalse();
  });
});
