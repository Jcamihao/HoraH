import type { Fluxo, NoFluxo, NoMenu } from '@hora-h/shared';

/**
 * Simulador do fluxo no navegador: mesmas regras do motor do bot (contrato, seção 4), sem API e sem WhatsApp.
 * Só nós `menu` e `mensagem` aparecem de verdade; `agendar` e `meus` viram um marcador e voltam ao início.
 * `atendente` manda o texto, marca a conversa como calada e o bot não responde mais até recomeçar (o "Reativar bot" do painel).
 * Como o bloco é instantâneo aqui, "0" num menu sempre volta ao início (não há menu de origem aberto).
 */
export interface Balao {
  de: 'bot' | 'cliente';
  texto: string;
}

export interface EstadoSimulador {
  fluxo: Fluxo;
  salao: string;
  /** Id do menu em que o cliente está. */
  no: string;
  /** Passou pelo nó atendente: o bot fica calado para este cliente até recomeçar. */
  calado: boolean;
}

export interface RespostaSimulador {
  estado: EstadoSimulador;
  baloes: Balao[];
}

export const MARCADOR_AGENDAR = '[bloco de agendamento: o cliente escolhe profissional, serviço e horário aqui]';
export const MARCADOR_MEUS = '[bloco de meus agendamentos: o cliente vê, remarca ou cancela os horários aqui]';
export const MARCADOR_ATENDENTE = '[atendente: o bot fica calado e a equipe é avisada]';
export const NAO_ENTENDI = 'Não entendi.';

/** Valores fixos para as variáveis, para o dono ver como a frase fica. */
const EXEMPLOS: Record<string, string> = {
  nome: 'Ana',
  profissional: 'Juliana',
  servico: 'Corte',
  quando: 'quarta, 4 de nov às 14:00',
  preco: 'R$ 60,00',
};

/** Mesma normalização do motor: sem acento, minúsculas e sem espaços nas pontas ("Início" = "inicio"). */
const normalizar = (t: string): string => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

const PALAVRAS_INICIO = ['menu', 'inicio', 'comecar', 'recomecar'];
const PALAVRAS_VOLTAR = ['0', 'voltar'];

/** Troca `{x}` pelo valor de exemplo. Variável que não existe vira vazio, nunca fica crua. */
export function interpolar(texto: string, salao: string): string {
  return texto.replace(/\{([^{}]*)\}/g, (_, nome: string) => {
    if (nome === 'salao') return salao;
    return Object.prototype.hasOwnProperty.call(EXEMPLOS, nome) ? EXEMPLOS[nome] : '';
  });
}

/** Texto do atendente: só {salao} sai; as demais variáveis viram vazio (igual ao motor do bot). */
export function interpolarSalao(texto: string, salao: string): string {
  return texto.replace(/\{([^{}]*)\}/g, (_, nome: string) => (nome === 'salao' ? salao : ''));
}

function textoDoMenu(menu: NoMenu, salao: string): string {
  const opcoes = menu.opcoes.map((op, i) => `${i + 1}) ${op.rotulo}`).join('\n');
  return `${interpolar(menu.texto, salao)}\n\n${opcoes}`;
}

/**
 * Segue os nós a partir de `alvo` (ou do início) até cair num menu. Mensagens e blocos juntam os pedaços
 * (texto, linha em branco, menu) numa só resposta do bot, como o motor faz. Atendente encerra o caminho
 * (com `calado: true`): o texto dele sai junto com as mensagens anteriores, sem menu.
 */
function avancar(fluxo: Fluxo, salao: string, alvo: string | null): { no: string; pecas: string[]; calado: boolean } {
  const porId = new Map<string, NoFluxo>(fluxo.nos.map((n) => [n.id, n]));
  const inicio = porId.get(fluxo.inicio);
  const pecas: string[] = [];
  let atual: string = alvo ?? fluxo.inicio;
  // Limite de passos igual ao do motor: nunca passa de nos.length nós numa resposta.
  for (let passo = 0; passo < fluxo.nos.length; passo += 1) {
    const no = porId.get(atual) ?? inicio;
    if (!no) break;
    if (no.tipo === 'menu') return { no: no.id, pecas: [...pecas, textoDoMenu(no, salao)], calado: false };
    if (no.tipo === 'mensagem') {
      pecas.push(interpolar(no.texto, salao));
      atual = no.destino ?? fluxo.inicio;
    } else if (no.tipo === 'atendente') {
      pecas.push(`${interpolarSalao(no.texto, salao)}\n\n${MARCADOR_ATENDENTE}`);
      return { no: fluxo.inicio, pecas, calado: true };
    } else {
      pecas.push(no.tipo === 'agendar' ? MARCADOR_AGENDAR : MARCADOR_MEUS);
      atual = fluxo.inicio;
    }
  }
  // Passou do limite (fluxo com ciclo ou nó faltando): para no início, como o motor cai no padrão.
  return { no: fluxo.inicio, pecas: [...pecas, inicio?.tipo === 'menu' ? textoDoMenu(inicio, salao) : ''], calado: false };
}

/** Começa a conversa de teste: mostra o menu inicial. */
export function iniciar(fluxo: Fluxo, salao: string): RespostaSimulador {
  const { no, pecas, calado } = avancar(fluxo, salao, null);
  return { estado: { fluxo, salao, no, calado }, baloes: [{ de: 'bot', texto: pecas.join('\n\n') }] };
}

/** Uma mensagem do cliente. Devolve o estado novo e os balões desta rodada (cliente e bot). */
export function responder(estado: EstadoSimulador, entrada: string): RespostaSimulador {
  const texto = entrada.trim();
  if (!texto) return { estado, baloes: [] };
  const chave = normalizar(texto);
  const baloes: Balao[] = [{ de: 'cliente', texto }];
  const { fluxo, salao } = estado;

  // Calado: o bot não responde mais a este cliente (o webhook fica em silêncio até o "Reativar bot").
  if (estado.calado) return { estado, baloes };

  if (PALAVRAS_INICIO.includes(chave)) {
    const { no, pecas, calado } = avancar(fluxo, salao, null);
    baloes.push({ de: 'bot', texto: pecas.join('\n\n') });
    return { estado: { ...estado, no, calado }, baloes };
  }

  const atual = fluxo.nos.find((n) => n.id === estado.no);
  // Estado de um nó que sumiu (o dono removeu ou mudou o fluxo): recomeça no início.
  const menu: NoFluxo | undefined = atual?.tipo === 'menu' ? atual : fluxo.nos.find((n) => n.id === fluxo.inicio);
  if (menu?.tipo !== 'menu') {
    const { no, pecas, calado } = avancar(fluxo, salao, null);
    baloes.push({ de: 'bot', texto: pecas.join('\n\n') });
    return { estado: { ...estado, no, calado }, baloes };
  }

  // Como o motor: "0"/"voltar" num menu que não é o início leva ao início; no início, não é uma opção.
  if (PALAVRAS_VOLTAR.includes(chave) && menu.id !== fluxo.inicio) {
    const { no, pecas, calado } = avancar(fluxo, salao, null);
    baloes.push({ de: 'bot', texto: pecas.join('\n\n') });
    return { estado: { ...estado, no, calado }, baloes };
  }

  const escolhida = /^[1-9]$/.test(chave) ? menu.opcoes[Number(chave) - 1] : undefined;
  if (escolhida) {
    const { no, pecas, calado } = avancar(fluxo, salao, escolhida.destino);
    baloes.push({ de: 'bot', texto: pecas.join('\n\n') });
    return { estado: { ...estado, no, calado }, baloes };
  }

  baloes.push({ de: 'bot', texto: `${NAO_ENTENDI} ${textoDoMenu(menu, salao)}` });
  return { estado: { ...estado, no: menu.id }, baloes };
}
