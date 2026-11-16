import {
  FLUXO_PADRAO,
  LIMITE_NOS_FLUXO,
  LIMITE_OPCOES_MENU,
  TEXTOS_PADRAO_AGENDAR,
  TEXTO_ATENDENTE_PADRAO,
  TEXTOS_PADRAO_MEUS,
  type Fluxo,
  type NoFluxo,
  type TipoNo,
} from '@hora-h/shared';

/**
 * Edição do fluxo. Funções puras: nunca mudam o fluxo recebido, devolvem um novo.
 * Se a operação não é válida, devolvem o mesmo fluxo e um motivo em `erro` (em português, para mostrar ao dono).
 */
export interface ResultadoEdicao {
  fluxo: Fluxo;
  erro?: string;
}

export type SentidoOpcao = 'cima' | 'baixo';

const TEXTO_MENU_NOVO = 'Escolha uma opção:';
const TEXTO_MENSAGEM_NOVA = 'Digite a mensagem.';
const ROTULO_OPCAO_NOVA = 'Nova opção';

const CHAVES_AGENDAR = new Set<string>(Object.keys(TEXTOS_PADRAO_AGENDAR));
const CHAVES_MEUS = new Set<string>(Object.keys(TEXTOS_PADRAO_MEUS));

const ehBloco = (no: NoFluxo | undefined): boolean => no?.tipo === 'agendar' || no?.tipo === 'meus';

function falha(fluxo: Fluxo, erro: string): ResultadoEdicao {
  return { fluxo, erro };
}

function trocarNo(fluxo: Fluxo, id: string, troca: (no: NoFluxo) => NoFluxo): Fluxo {
  return { ...fluxo, nos: fluxo.nos.map((no) => (no.id === id ? troca(no) : no)) };
}

/** Id livre para um nó novo. Blocos prontos têm id fixo (só existe um de cada). */
export function novoId(fluxo: Fluxo, tipo: TipoNo): string {
  if (tipo === 'agendar' || tipo === 'meus') return tipo;
  const existentes = new Set(fluxo.nos.map((no) => no.id));
  let n = 1;
  while (existentes.has(`${tipo}-${n}`)) n += 1;
  return `${tipo}-${n}`;
}

/** Motivo para não adicionar um atendente (o fluxo aceita um só). Vazio = pode adicionar. */
export function motivoSemAtendente(fluxo: Fluxo): string {
  return fluxo.nos.some((no) => no.tipo === 'atendente') ? 'O fluxo já tem um bloco de atendente.' : '';
}

/** Adiciona um nó. Menu nasce com uma opção que volta a ele mesmo; mensagem termina o atendimento. */
export function adicionarNo(fluxo: Fluxo, tipo: TipoNo, x: number, y: number): ResultadoEdicao {
  if ((tipo === 'agendar' || tipo === 'meus') && fluxo.nos.some((no) => no.tipo === tipo)) {
    return falha(fluxo, tipo === 'agendar' ? 'Já existe um bloco "Agendar" no fluxo.' : 'Já existe um bloco "Meus agendamentos" no fluxo.');
  }
  if (tipo === 'atendente') {
    const motivo = motivoSemAtendente(fluxo);
    if (motivo) return falha(fluxo, motivo);
  }
  if (fluxo.nos.length >= LIMITE_NOS_FLUXO) return falha(fluxo, `O fluxo pode ter no máximo ${LIMITE_NOS_FLUXO} nós.`);
  const id = novoId(fluxo, tipo);
  const base = { id, x: Math.max(0, x), y: Math.max(0, y) };
  let no: NoFluxo;
  if (tipo === 'menu') {
    no = { ...base, tipo: 'menu', texto: TEXTO_MENU_NOVO, opcoes: [{ rotulo: ROTULO_OPCAO_NOVA, destino: id }] };
  } else if (tipo === 'mensagem') {
    no = { ...base, tipo: 'mensagem', texto: TEXTO_MENSAGEM_NOVA, destino: null };
  } else if (tipo === 'agendar') {
    no = { ...base, tipo: 'agendar', textos: {} };
  } else if (tipo === 'atendente') {
    no = { ...base, tipo: 'atendente', texto: TEXTO_ATENDENTE_PADRAO };
  } else {
    no = { ...base, tipo: 'meus', textos: {} };
  }
  return { fluxo: { ...fluxo, nos: [...fluxo.nos, no] } };
}

/**
 * Remove um nó e limpa as ligações para ele: opção de menu fica com destino vazio (a validação aponta),
 * mensagem passa a terminar o atendimento. Não remove o início.
 */
export function removerNo(fluxo: Fluxo, id: string): ResultadoEdicao {
  if (!fluxo.nos.some((no) => no.id === id)) return falha(fluxo, 'Nó não encontrado.');
  if (fluxo.inicio === id) return falha(fluxo, 'O início do fluxo não pode ser removido. Defina outro menu como início antes.');
  const nos = fluxo.nos
    .filter((no) => no.id !== id)
    .map((no): NoFluxo => {
      if (no.tipo === 'menu' && no.opcoes.some((op) => op.destino === id)) {
        return { ...no, opcoes: no.opcoes.map((op) => (op.destino === id ? { ...op, destino: '' } : op)) };
      }
      if (no.tipo === 'mensagem' && no.destino === id) return { ...no, destino: null };
      return no;
    });
  return { fluxo: { ...fluxo, nos } };
}

export function moverNo(fluxo: Fluxo, id: string, x: number, y: number): Fluxo {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return fluxo;
  return trocarNo(fluxo, id, (no) => ({ ...no, x: Math.max(0, x), y: Math.max(0, y) }));
}

/** Liga uma saída (opção do menu, ou o destino da mensagem) a um nó. */
export function ligar(fluxo: Fluxo, origemId: string, indiceOpcao: number | null, destinoId: string): ResultadoEdicao {
  const origem = fluxo.nos.find((no) => no.id === origemId);
  if (!origem) return falha(fluxo, 'Nó de origem não encontrado.');
  if (ehBloco(origem)) return falha(fluxo, 'Este bloco pronto não tem saída.');
  if (origem.tipo === 'atendente') return falha(fluxo, 'O bloco de atendente não tem saída: a conversa termina nele.');
  if (origemId === destinoId) return falha(fluxo, 'Um nó não pode ligar nele mesmo.');
  if (!fluxo.nos.some((no) => no.id === destinoId)) return falha(fluxo, 'Destino não encontrado.');
  if (origem.tipo === 'menu') {
    if (indiceOpcao === null || indiceOpcao < 0 || indiceOpcao >= origem.opcoes.length) return falha(fluxo, 'Opção não encontrada.');
    return {
      fluxo: trocarNo(fluxo, origemId, (no) => ({
        ...(no as typeof origem),
        opcoes: origem.opcoes.map((op, i) => (i === indiceOpcao ? { ...op, destino: destinoId } : op)),
      })),
    };
  }
  if (indiceOpcao !== null) return falha(fluxo, 'Mensagem tem uma saída só.');
  return { fluxo: trocarNo(fluxo, origemId, (no) => ({ ...(no as typeof origem), destino: destinoId })) };
}

/** Tira a ligação: opção de menu fica com destino vazio (a validação aponta), mensagem termina o atendimento. */
export function desligar(fluxo: Fluxo, origemId: string, indiceOpcao: number | null): ResultadoEdicao {
  const origem = fluxo.nos.find((no) => no.id === origemId);
  if (!origem) return falha(fluxo, 'Nó de origem não encontrado.');
  if (ehBloco(origem)) return falha(fluxo, 'Este bloco pronto não tem saída.');
  if (origem.tipo === 'atendente') return falha(fluxo, 'O bloco de atendente não tem saída: a conversa termina nele.');
  if (origem.tipo === 'menu') {
    if (indiceOpcao === null || indiceOpcao < 0 || indiceOpcao >= origem.opcoes.length) return falha(fluxo, 'Opção não encontrada.');
    return {
      fluxo: trocarNo(fluxo, origemId, (no) => ({
        ...(no as typeof origem),
        opcoes: origem.opcoes.map((op, i) => (i === indiceOpcao ? { ...op, destino: '' } : op)),
      })),
    };
  }
  if (indiceOpcao !== null) return falha(fluxo, 'Mensagem tem uma saída só.');
  return { fluxo: trocarNo(fluxo, origemId, (no) => ({ ...(no as typeof origem), destino: null })) };
}

export function adicionarOpcao(fluxo: Fluxo, menuId: string): ResultadoEdicao {
  const menu = fluxo.nos.find((no) => no.id === menuId);
  if (menu?.tipo !== 'menu') return falha(fluxo, 'Só menus têm opções.');
  if (menu.opcoes.length >= LIMITE_OPCOES_MENU) return falha(fluxo, `O menu pode ter no máximo ${LIMITE_OPCOES_MENU} opções.`);
  return {
    fluxo: trocarNo(fluxo, menuId, (no) => ({
      ...(no as typeof menu),
      opcoes: [...menu.opcoes, { rotulo: ROTULO_OPCAO_NOVA, destino: menuId }],
    })),
  };
}

export function removerOpcao(fluxo: Fluxo, menuId: string, indice: number): ResultadoEdicao {
  const menu = fluxo.nos.find((no) => no.id === menuId);
  if (menu?.tipo !== 'menu') return falha(fluxo, 'Só menus têm opções.');
  if (indice < 0 || indice >= menu.opcoes.length) return falha(fluxo, 'Opção não encontrada.');
  if (menu.opcoes.length === 1) return falha(fluxo, 'O menu precisa de pelo menos uma opção.');
  return {
    fluxo: trocarNo(fluxo, menuId, (no) => ({ ...(no as typeof menu), opcoes: menu.opcoes.filter((_, i) => i !== indice) })),
  };
}

/** Troca a opção com a vizinha. Fora da lista: devolve o mesmo fluxo, sem erro. */
export function moverOpcao(fluxo: Fluxo, menuId: string, indice: number, sentido: SentidoOpcao): ResultadoEdicao {
  const menu = fluxo.nos.find((no) => no.id === menuId);
  if (menu?.tipo !== 'menu') return falha(fluxo, 'Só menus têm opções.');
  const alvo = sentido === 'cima' ? indice - 1 : indice + 1;
  if (indice < 0 || indice >= menu.opcoes.length || alvo < 0 || alvo >= menu.opcoes.length) return { fluxo };
  const opcoes = [...menu.opcoes];
  [opcoes[indice], opcoes[alvo]] = [opcoes[alvo], opcoes[indice]];
  return { fluxo: trocarNo(fluxo, menuId, (no) => ({ ...(no as typeof menu), opcoes })) };
}

export function editarTexto(fluxo: Fluxo, id: string, texto: string): ResultadoEdicao {
  const no = fluxo.nos.find((n) => n.id === id);
  if (!no) return falha(fluxo, 'Nó não encontrado.');
  if (no.tipo !== 'menu' && no.tipo !== 'mensagem' && no.tipo !== 'atendente') return falha(fluxo, 'Este bloco pronto usa os textos dele.');
  return { fluxo: trocarNo(fluxo, id, (n) => ({ ...(n as typeof no), texto })) };
}

export function editarRotulo(fluxo: Fluxo, menuId: string, indice: number, rotulo: string): ResultadoEdicao {
  const menu = fluxo.nos.find((no) => no.id === menuId);
  if (menu?.tipo !== 'menu') return falha(fluxo, 'Só menus têm opções.');
  if (indice < 0 || indice >= menu.opcoes.length) return falha(fluxo, 'Opção não encontrada.');
  return {
    fluxo: trocarNo(fluxo, menuId, (no) => ({
      ...(no as typeof menu),
      opcoes: menu.opcoes.map((op, i) => (i === indice ? { ...op, rotulo } : op)),
    })),
  };
}

/** Texto de um bloco pronto. Valor vazio remove a chave: volta ao texto padrão. */
export function editarTextoBloco(fluxo: Fluxo, id: string, chave: string, valor: string): ResultadoEdicao {
  const no = fluxo.nos.find((n) => n.id === id);
  if (!no) return falha(fluxo, 'Nó não encontrado.');
  if (no.tipo === 'agendar') {
    if (!CHAVES_AGENDAR.has(chave)) return falha(fluxo, `"${chave}" não é um texto do bloco Agendar.`);
  } else if (no.tipo === 'meus') {
    if (!CHAVES_MEUS.has(chave)) return falha(fluxo, `"${chave}" não é um texto do bloco Meus agendamentos.`);
  } else {
    return falha(fluxo, 'Só os blocos prontos têm textos próprios.');
  }
  return {
    fluxo: trocarNo(fluxo, id, (n) => {
      const atuais: Record<string, string> = { ...((n as unknown as { textos?: Record<string, string> }).textos ?? {}) };
      if (valor === '') delete atuais[chave];
      else atuais[chave] = valor;
      return { ...n, textos: atuais } as NoFluxo;
    }),
  };
}

export function definirInicio(fluxo: Fluxo, id: string): ResultadoEdicao {
  const no = fluxo.nos.find((n) => n.id === id);
  if (!no) return falha(fluxo, 'Nó não encontrado.');
  if (no.tipo !== 'menu') return falha(fluxo, 'O início do fluxo tem de ser um menu.');
  return { fluxo: { ...fluxo, inicio: id } };
}

export const ROTULO_TIPO_NO: Record<TipoNo, string> = {
  menu: 'Menu',
  mensagem: 'Mensagem',
  agendar: 'Agendar',
  meus: 'Meus agendamentos',
  atendente: 'Falar com atendente',
};

/** Texto de uma linha que resume o nó (para listas e escolha de destino). */
export function resumoNo(no: NoFluxo): string {
  if (no.tipo === 'menu' || no.tipo === 'mensagem' || no.tipo === 'atendente') {
    const linha = no.texto.replace(/\s+/g, ' ').trim();
    const curto = linha.length > 60 ? `${linha.slice(0, 60)}…` : linha;
    return curto || `${ROTULO_TIPO_NO[no.tipo]} sem texto`;
  }
  return no.tipo === 'agendar'
    ? 'Busca horário, reserva e pede o nome (bloco pronto)'
    : 'Mostra, remarca e cancela os horários do cliente (bloco pronto)';
}

/** Erros da validação que falam de um nó: o validador começa cada um com `Nó "<id>"` (id cortado em 40). */
export function errosDoNo(erros: string[], id: string): string[] {
  const rotulo = `Nó "${id.length > 40 ? `${id.slice(0, 40)}…` : id}"`;
  return erros.filter((e) => e.startsWith(rotulo));
}

/** Fluxo inicial de um salão sem fluxo publicado: o padrão. Cópia para não mexer na constante. */
export function fluxoPadraoCopia(): Fluxo {
  return structuredClone(FLUXO_PADRAO);
}
