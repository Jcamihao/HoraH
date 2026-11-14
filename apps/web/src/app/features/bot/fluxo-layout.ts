import type { NoFluxo } from '@hora-h/shared';

/** Geometria do canvas (só visual): tamanhos dos cartões, pontos de ligação e a curva entre eles. */
export interface Ponto {
  x: number;
  y: number;
}

export const LARGURA_CARTAO = 240;
const ALTURA_CABECALHO = 56;
/** 44 px = alvo de toque do contrato: a linha da opção é tão alta quanto o pontinho de saída clicável. */
const ALTURA_OPCAO = 44;
const ALTURA_CORPO_MINIMO = 56;
export const MARGEM_CANVAS = 120;
const TAMANHO_MINIMO_CANVAS = { largura: 960, altura: 600 };

/** Altura cresce com as opções do menu: uma linha por opção. Os demais nós têm corpo fixo. */
export function tamanhoDoCartao(no: NoFluxo): { largura: number; altura: number } {
  if (no.tipo === 'menu') {
    return { largura: LARGURA_CARTAO, altura: ALTURA_CABECALHO + ALTURA_OPCAO * Math.max(1, no.opcoes.length) };
  }
  return { largura: LARGURA_CARTAO, altura: ALTURA_CABECALHO + ALTURA_CORPO_MINIMO };
}

/**
 * Ponto de saída: a borda direita, na linha da opção (menu) ou no meio do cartão (mensagem e blocos).
 * Índice `null` vale para mensagem; para menu, use o índice da opção.
 */
export function pontoDeSaida(no: NoFluxo, indice: number | null): Ponto {
  const { largura, altura } = tamanhoDoCartao(no);
  if (no.tipo === 'menu' && indice !== null) {
    return { x: no.x + largura, y: no.y + ALTURA_CABECALHO + ALTURA_OPCAO * indice + ALTURA_OPCAO / 2 };
  }
  return { x: no.x + largura, y: no.y + altura / 2 };
}

/** Ponto de entrada: a borda esquerda, na altura do cabeçalho. */
export function pontoDeEntrada(no: NoFluxo): Ponto {
  return { x: no.x, y: no.y + ALTURA_CABECALHO / 2 };
}

/**
 * Caminho SVG de uma ligação: curva de Bézier cúbica horizontal, de `origem` até `destino`.
 * A curva sai e chega na horizontal; o recuo cresce com a distância, com um mínimo para ligações curtas.
 */
export function caminhoLigacao(origem: Ponto, destino: Ponto): string {
  const recuo = Math.max(40, Math.abs(destino.x - origem.x) / 2);
  const c1x = origem.x + recuo;
  const c2x = destino.x - recuo;
  return `M ${origem.x} ${origem.y} C ${c1x} ${origem.y}, ${c2x} ${destino.y}, ${destino.x} ${destino.y}`;
}

/** Tamanho do canvas: cobre todos os cartões, com margem, e nunca fica menor que o mínimo. */
export function limitesDoCanvas(nos: NoFluxo[]): { largura: number; altura: number } {
  let largura = TAMANHO_MINIMO_CANVAS.largura;
  let altura = TAMANHO_MINIMO_CANVAS.altura;
  for (const no of nos) {
    const t = tamanhoDoCartao(no);
    largura = Math.max(largura, no.x + t.largura + MARGEM_CANVAS);
    altura = Math.max(altura, no.y + t.altura + MARGEM_CANVAS);
  }
  return { largura, altura };
}

/** Coordenada que o canvas aceita: inteira e nunca negativa. */
export function limitarCoordenada(valor: number): number {
  return Number.isFinite(valor) ? Math.max(0, Math.round(valor)) : 0;
}

/** Altura do cabeçalho do cartão (onde se arrasta). Usada pelo canvas para posicionar o corpo. */
export const ALTURA_CABECALHO_CARTAO = ALTURA_CABECALHO;
export const ALTURA_OPCAO_CARTAO = ALTURA_OPCAO;
/** Lado da área clicável do pontinho de saída. Não pode passar da altura da linha da opção, senão alvos vizinhos se sobrepõem. */
export const ALVO_SAIDA = ALTURA_OPCAO;
/** Quanto uma seta do teclado move um cartão, em px. */
export const PASSO_TECLADO = 8;
/** Movimento menor que isso é clique, não arrasto. */
const LIMIAR_ARRASTO = 4;

/** Posição depois de arrastar `dx,dy` a partir de (x0,y0): inteira e nunca negativa. */
export function posicaoArrastada(x0: number, y0: number, dx: number, dy: number): Ponto {
  return { x: limitarCoordenada(x0 + dx), y: limitarCoordenada(y0 + dy) };
}

/** Deslocamento de uma tecla de seta (8 px); `null` para qualquer outra tecla. */
export function deslocamentoDaSeta(tecla: string): Ponto | null {
  switch (tecla) {
    case 'ArrowLeft':
      return { x: -PASSO_TECLADO, y: 0 };
    case 'ArrowRight':
      return { x: PASSO_TECLADO, y: 0 };
    case 'ArrowUp':
      return { x: 0, y: -PASSO_TECLADO };
    case 'ArrowDown':
      return { x: 0, y: PASSO_TECLADO };
    default:
      return null;
  }
}

/** Passou do limiar de arrasto? Movimento pequeno conta como clique. */
export function houveArrasto(dx: number, dy: number): boolean {
  return Math.abs(dx) > LIMIAR_ARRASTO || Math.abs(dy) > LIMIAR_ARRASTO;
}

/** Cartão que está sob o ponto (coordenadas do canvas). O último desenhado ganha, como na tela. */
export function cartaoEmPonto(nos: NoFluxo[], ponto: Ponto): NoFluxo | null {
  for (let i = nos.length - 1; i >= 0; i -= 1) {
    const no = nos[i];
    const { largura, altura } = tamanhoDoCartao(no);
    if (ponto.x >= no.x && ponto.x <= no.x + largura && ponto.y >= no.y && ponto.y <= no.y + altura) return no;
  }
  return null;
}

/** Saídas que o canvas desenha: uma por opção do menu, uma da mensagem. Blocos prontos não têm saída. */
export function saidasDoNo(no: NoFluxo): { indice: number | null; destino: string | null }[] {
  if (no.tipo === 'menu') return no.opcoes.map((op, indice) => ({ indice, destino: op.destino || null }));
  if (no.tipo === 'mensagem') return [{ indice: null, destino: no.destino }];
  return [];
}

export interface Ligacao {
  /** Identidade estável para o `@for` (origem + índice). */
  chave: string;
  origemId: string;
  indice: number | null;
  destinoId: string;
  caminho: string;
}

/** Ligações desenhadas: só as que apontam para um nó que existe. Destino vazio ou sumido não tem linha (a validação já aponta). */
export function ligacoesDoFluxo(nos: NoFluxo[]): Ligacao[] {
  const porId = new Map(nos.map((no) => [no.id, no]));
  const ligacoes: Ligacao[] = [];
  for (const origem of nos) {
    for (const saida of saidasDoNo(origem)) {
      const destino = saida.destino ? porId.get(saida.destino) : undefined;
      if (!destino) continue;
      ligacoes.push({
        chave: `${origem.id}#${saida.indice ?? 'msg'}`,
        origemId: origem.id,
        indice: saida.indice,
        destinoId: destino.id,
        caminho: caminhoLigacao(pontoDeSaida(origem, saida.indice), pontoDeEntrada(destino)),
      });
    }
  }
  return ligacoes;
}
