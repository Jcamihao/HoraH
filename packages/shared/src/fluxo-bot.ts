/**
 * Fluxo do assistente virtual (bot do WhatsApp). O dono desenha os menus e as mensagens; os blocos
 * "agendar" e "meus" são prontos e usam as regras reais da agenda. Este arquivo é o contrato único
 * (API e tela): tipos, validação e o fluxo/textos padrão, que reproduzem o bot de antes da tela.
 */

export const VERSAO_FLUXO = 1;
export const LIMITE_NOS_FLUXO = 30;
export const LIMITE_OPCOES_MENU = 9;
export const LIMITE_TEXTO_FLUXO = 800;
export const LIMITE_ROTULO_FLUXO = 60;
const LIMITE_ID_NO = 60;

export type TipoNo = 'menu' | 'mensagem' | 'agendar' | 'meus' | 'atendente';

interface NoBase { id: string; x: number; y: number }   // x,y: posição no canvas (só visual)

export interface OpcaoMenu { rotulo: string; destino: string }

export interface NoMenu extends NoBase {
  tipo: 'menu';
  texto: string;                                          // cabeçalho; o bot acrescenta "1) …" por opção
  opcoes: OpcaoMenu[];                                    // destino = id de outro nó; 1 a 9 opções
}
export interface NoMensagem extends NoBase {
  tipo: 'mensagem';
  texto: string;
  destino: string | null;                                 // null = termina e volta ao início do fluxo
}
export interface NoAgendar extends NoBase {
  tipo: 'agendar';
  textos: TextosAgendar;                                  // todos opcionais; ausente = texto padrão
}
export interface NoMeus extends NoBase {
  tipo: 'meus';
  textos: TextosMeus;
}
/** Passa a conversa para uma pessoa: envia o texto, fica calado para o cliente e avisa o painel. Termina (não liga para nada). */
export interface NoAtendente extends NoBase {
  tipo: 'atendente';
  texto: string;
}
export type NoFluxo = NoMenu | NoMensagem | NoAgendar | NoMeus | NoAtendente;

/** Texto padrão do nó "atendente" (o dono pode trocar no editor). */
export const TEXTO_ATENDENTE_PADRAO = 'Certo! Avisei a equipe. Em instantes alguém responde por aqui.';

export interface Fluxo {
  versao: 1;
  inicio: string;                                         // id de um nó `menu`
  nos: NoFluxo[];
}

/** Frases fixas do bloco "agendar". A lista de profissionais, serviços, dias e horários é gerada pelo código. */
export interface TextosAgendar {
  perguntaProfissional?: string;
  perguntaServico?: string;
  perguntaDia?: string;
  perguntaHorario?: string;
  perguntaNome?: string;
  nomeInvalido?: string;
  resumoTitulo?: string;
  avisoLgpd?: string;
  agendado?: string;
  naoEntendi?: string;
  cancelouTudo?: string;
  semHorarios?: string;
  semDias?: string;
  diaLotado?: string;
}

/** Frases fixas do bloco "meus agendamentos". A lista de horários é gerada pelo código. */
export interface TextosMeus {
  listaTitulo?: string;
  listaRodape?: string;
  semAgendamentos?: string;
  menuAcao?: string;
  cancelado?: string;
  remarcarConfirma?: string;
  remarcarMantido?: string;
}

export const VARIAVEIS_FLUXO = [
  { nome: 'salao', descricao: 'nome do salão' },
  { nome: 'nome', descricao: 'nome do cliente' },
  { nome: 'profissional', descricao: 'nome do profissional' },
  { nome: 'servico', descricao: 'nome do serviço' },
  { nome: 'quando', descricao: 'dia e horário por extenso' },
  { nome: 'preco', descricao: 'preço do serviço' },
] as const;

/** Respostas da API de fluxo (seção 3 do contrato). */
export interface FluxoBotRespostaDto {
  fluxo: Fluxo;
  temRascunho: boolean;
  publicadoEm: string | null;
  usandoPadrao: boolean;
}

export const TEXTO_MENU_PADRAO = 'Olá! Sou o assistente de agendamento de {salao}. Responda com o número da opção:';

export const TEXTOS_PADRAO_AGENDAR: Required<TextosAgendar> = {
  perguntaProfissional: 'Com quem você quer marcar?',
  perguntaServico: 'O que você vai fazer com {profissional}?',
  perguntaDia: 'Qual dia?',
  perguntaHorario: 'Qual horário?',
  perguntaNome: 'Para finalizar, qual é o seu nome?',
  nomeInvalido: 'Qual é o seu nome?',
  resumoTitulo: 'Confira:',
  avisoLgpd: 'Ao confirmar, você concorda em usar seu nome e WhatsApp para este agendamento e para receber avisos sobre ele.',
  agendado: '',
  naoEntendi: 'Não entendi.',
  cancelouTudo: 'Tudo bem, não marquei nada. Digite menu para recomeçar.',
  semHorarios: 'Ainda não tem horários abertos para marcar por aqui. Fale direto com o salão.',
  semDias: 'Não encontrei dias livres nos próximos meses. Fale direto com o salão.',
  diaLotado: 'Esse dia acabou de lotar. Digite menu para escolher outro.',
};

export const TEXTOS_PADRAO_MEUS: Required<TextosMeus> = {
  listaTitulo: 'Seus horários:',
  listaRodape: 'Responda com o número para remarcar ou cancelar.\n0) Voltar',
  semAgendamentos: 'Você não tem horários marcados. Para marcar um, digite menu e escolha 1.',
  menuAcao: '1) Remarcar\n2) Cancelar\n3) Voltar ao menu',
  cancelado: 'Pronto, cancelei o seu horário. Para marcar outro, digite menu.',
  remarcarConfirma: 'Remarcar para {quando}?\n\n1) Confirmar\n2) Cancelar',
  remarcarMantido: 'Tudo bem, mantive o horário como estava. Digite menu para outras opções.',
};

/** Fluxo que reproduz o bot de antes da tela: "1) Agendar", "2) Meus agendamentos". */
export const FLUXO_PADRAO: Fluxo = {
  versao: VERSAO_FLUXO,
  inicio: 'menu-inicio',
  nos: [
    {
      id: 'menu-inicio', tipo: 'menu', x: 40, y: 80, texto: TEXTO_MENU_PADRAO,
      opcoes: [
        { rotulo: 'Agendar', destino: 'agendar' },
        { rotulo: 'Meus agendamentos', destino: 'meus' },
      ],
    },
    { id: 'agendar', tipo: 'agendar', x: 380, y: 40, textos: {} },
    { id: 'meus', tipo: 'meus', x: 380, y: 240, textos: {} },
  ],
};

// ------------------------------------------------------------------ validação

type Registro = Record<string, unknown>;
const ehRegistro = (v: unknown): v is Registro => typeof v === 'object' && v !== null && !Array.isArray(v);
const NOMES_VARIAVEIS = new Set<string>(VARIAVEIS_FLUXO.map((v) => v.nome));
const CHAVES_AGENDAR = new Set<string>(Object.keys(TEXTOS_PADRAO_AGENDAR));
const CHAVES_MEUS = new Set<string>(Object.keys(TEXTOS_PADRAO_MEUS));
const TIPOS = new Set<string>(['menu', 'mensagem', 'agendar', 'meus', 'atendente']);
const CHAVES_RAIZ = new Set<string>(['versao', 'inicio', 'nos']);
const CHAVES_NO: Record<string, Set<string>> = {
  menu: new Set(['id', 'tipo', 'x', 'y', 'texto', 'opcoes']),
  mensagem: new Set(['id', 'tipo', 'x', 'y', 'texto', 'destino']),
  agendar: new Set(['id', 'tipo', 'x', 'y', 'textos']),
  meus: new Set(['id', 'tipo', 'x', 'y', 'textos']),
  atendente: new Set(['id', 'tipo', 'x', 'y', 'texto']),
};
const CHAVES_OPCAO = new Set(['rotulo', 'destino']);
const LISTA_VARIAVEIS = VARIAVEIS_FLUXO.map((v) => `{${v.nome}}`).join(', ');

/** Corta o que veio de fora antes de repetir numa mensagem de erro (a entrada pode ter 100 KB). */
const curto = (v: unknown): string => {
  const t = String(v);
  return t.length > 40 ? `${t.slice(0, 40)}…` : t;
};

/** Recusa chaves fora da lista (inclui `__proto__` e `constructor`): o que passa na validação é o que fica salvo. */
function checarChaves(obj: Registro, permitidas: Set<string>, onde: string, erros: string[]): void {
  for (const chave of Object.keys(obj)) {
    if (!permitidas.has(chave)) erros.push(`${onde}: campo "${curto(chave)}" não existe.`);
  }
}

/** Variáveis `{x}` que não existem na lista. Ignora chaves soltas sem fechamento. */
function variaveisDesconhecidas(texto: string): string[] {
  const achadas = [...texto.matchAll(/\{([^{}]*)\}/g)].map((m) => m[1]);
  return achadas.filter((nome) => !NOMES_VARIAVEIS.has(nome)).map((nome) => `{${nome}}`);
}

function checarTexto(texto: unknown, onde: string, obrigatorio: boolean, erros: string[]): void {
  if (typeof texto !== 'string') {
    erros.push(`${onde}: o texto é obrigatório.`);
    return;
  }
  if (obrigatorio && texto.trim().length === 0) erros.push(`${onde}: o texto não pode ficar vazio.`);
  if (texto.length > LIMITE_TEXTO_FLUXO) erros.push(`${onde}: o texto passa de ${LIMITE_TEXTO_FLUXO} caracteres.`);
  const desconhecidas = variaveisDesconhecidas(texto);
  if (desconhecidas.length) {
    erros.push(`${onde}: variável desconhecida ${desconhecidas.map(curto).join(', ')}. Use só: ${LISTA_VARIAVEIS}.`);
  }
}

function checarTextosBloco(textos: unknown, chaves: Set<string>, onde: string, erros: string[]): void {
  if (textos === undefined) return;
  if (!ehRegistro(textos)) {
    erros.push(`${onde}: os textos do bloco têm formato inválido.`);
    return;
  }
  for (const [chave, valor] of Object.entries(textos)) {
    if (!chaves.has(chave)) {
      erros.push(`${onde}: texto "${curto(chave)}" não existe neste bloco.`);
      continue;
    }
    if (valor === undefined) continue;
    // Texto vazio num bloco pronto significa "usar o padrão"; por isso não é obrigatório.
    checarTexto(valor, `${onde} (${chave})`, false, erros);
  }
}

/** Erros que impedem salvar ou publicar. Lista vazia = fluxo válido. Nunca lança: a entrada vem de fora. */
export function validarFluxo(entrada: unknown): string[] {
  const erros: string[] = [];
  if (!ehRegistro(entrada)) return ['O fluxo tem de ser um objeto.'];
  checarChaves(entrada, CHAVES_RAIZ, 'Fluxo', erros);
  if (entrada['versao'] !== VERSAO_FLUXO) erros.push(`Versão do fluxo desconhecida (use ${VERSAO_FLUXO}).`);
  const nos = entrada['nos'];
  if (!Array.isArray(nos)) return [...erros, 'Os nós do fluxo têm de ser uma lista.'];
  if (nos.length === 0) erros.push('O fluxo precisa de pelo menos um nó.');
  if (nos.length > LIMITE_NOS_FLUXO) return [...erros, `O fluxo pode ter no máximo ${LIMITE_NOS_FLUXO} nós.`]; // nem olha o resto

  const ids = new Map<string, Registro>();
  let agendar = 0;
  let meus = 0;
  let atendentes = 0;
  nos.forEach((bruto: unknown, i: number) => {
    if (!ehRegistro(bruto)) {
      erros.push(`Nó ${i + 1}: formato inválido.`);
      return;
    }
    const id = bruto['id'];
    const onde = typeof id === 'string' && id ? `Nó "${curto(id)}"` : `Nó ${i + 1}`;
    if (typeof id !== 'string' || id.trim() === '' || id.length > LIMITE_ID_NO) {
      erros.push(`${onde}: identificador inválido.`);
    } else if (ids.has(id)) {
      erros.push(`${onde}: há mais de um nó com este identificador.`);
    } else {
      ids.set(id, bruto);
    }
    if (typeof bruto['x'] !== 'number' || typeof bruto['y'] !== 'number' || !Number.isFinite(bruto['x']) || !Number.isFinite(bruto['y'])) {
      erros.push(`${onde}: posição inválida.`);
    }
    const tipo = bruto['tipo'];
    if (typeof tipo !== 'string' || !TIPOS.has(tipo)) {
      erros.push(`${onde}: tipo de nó desconhecido.`);
      return;
    }
    checarChaves(bruto, CHAVES_NO[tipo], onde, erros);
    if (tipo === 'menu') {
      checarTexto(bruto['texto'], `${onde} (menu)`, true, erros);
      const opcoes = bruto['opcoes'];
      if (!Array.isArray(opcoes) || opcoes.length < 1 || opcoes.length > LIMITE_OPCOES_MENU) {
        erros.push(`${onde}: o menu precisa de 1 a ${LIMITE_OPCOES_MENU} opções.`);
      } else {
        opcoes.forEach((op: unknown, j: number) => {
          const rotulo = ehRegistro(op) ? op['rotulo'] : undefined;
          if (ehRegistro(op)) checarChaves(op, CHAVES_OPCAO, `${onde}, opção ${j + 1}`, erros);
          if (!ehRegistro(op) || typeof op['destino'] !== 'string' || !op['destino']) {
            erros.push(`${onde}, opção ${j + 1}: destino ausente.`);
          }
          if (typeof rotulo !== 'string' || rotulo.trim().length === 0) {
            erros.push(`${onde}, opção ${j + 1}: o rótulo não pode ficar vazio.`);
          } else if (rotulo.length > LIMITE_ROTULO_FLUXO) {
            erros.push(`${onde}, opção ${j + 1}: o rótulo passa de ${LIMITE_ROTULO_FLUXO} caracteres.`);
          }
        });
      }
    } else if (tipo === 'mensagem') {
      checarTexto(bruto['texto'], `${onde} (mensagem)`, true, erros);
      const destino = bruto['destino'];
      if (destino !== null && (typeof destino !== 'string' || !destino)) {
        erros.push(`${onde}: destino inválido (use vazio para terminar).`);
      }
    } else if (tipo === 'agendar') {
      agendar += 1;
      checarTextosBloco(bruto['textos'], CHAVES_AGENDAR, onde, erros);
    } else if (tipo === 'meus') {
      meus += 1;
      checarTextosBloco(bruto['textos'], CHAVES_MEUS, onde, erros);
    } else {
      atendentes += 1;
      checarTexto(bruto['texto'], `${onde} (atendente)`, true, erros);
    }
  });

  if (agendar > 1) erros.push('Só pode haver um bloco "Agendar" no fluxo.');
  if (meus > 1) erros.push('Só pode haver um bloco "Meus agendamentos" no fluxo.');
  if (atendentes > 1) erros.push('Só pode haver um nó "Falar com atendente" no fluxo.');

  // Ligações: destinos existem; o início é um menu.
  for (const [id, no] of ids) {
    for (const destino of destinosDe(no)) {
      if (!ids.has(destino)) erros.push(`Nó "${curto(id)}": liga para um nó que não existe ("${curto(destino)}").`);
    }
  }
  const inicio = entrada['inicio'];
  if (typeof inicio !== 'string' || !ids.has(inicio)) {
    erros.push('O início do fluxo aponta para um nó que não existe.');
  } else if (ids.get(inicio)!['tipo'] !== 'menu') {
    erros.push('O início do fluxo tem de ser um menu.');
  }

  // Mensagens ligadas só entre si, em ciclo, fariam o bot girar sem parar.
  const msgCiclo = 'Há mensagens ligadas em ciclo sem passar por um menu. Ligue uma delas a um menu ou deixe o destino vazio.';
  for (const no of ids.values()) {
    if (no['tipo'] !== 'mensagem') continue;
    const visitados = new Set<string>();
    let atual: Registro | undefined = no;
    while (atual && atual['tipo'] === 'mensagem') {
      const atualId = String(atual['id']);
      if (visitados.has(atualId)) {
        if (!erros.includes(msgCiclo)) erros.push(msgCiclo);
        break;
      }
      visitados.add(atualId);
      if (typeof atual['destino'] !== 'string') break;
      atual = ids.get(atual['destino']);
    }
  }
  return erros;
}

/** Destinos de um nó já validado (menu: opções; mensagem: destino). Blocos prontos não ligam para nada. */
function destinosDe(no: Registro): string[] {
  if (no['tipo'] === 'menu' && Array.isArray(no['opcoes'])) {
    return no['opcoes'].map((op: unknown) => (ehRegistro(op) ? op['destino'] : undefined)).filter((d): d is string => typeof d === 'string');
  }
  if (no['tipo'] === 'mensagem' && typeof no['destino'] === 'string') return [no['destino']];
  return [];
}

/**
 * Avisos que não impedem publicar: nós que o cliente nunca alcança a partir do início.
 * Só faz sentido sobre um fluxo sem erros (use depois de `validarFluxo`).
 */
export function avisosFluxo(entrada: unknown): string[] {
  if (!ehRegistro(entrada) || !Array.isArray(entrada['nos'])) return [];
  const nos = entrada['nos'].filter(ehRegistro);
  const porId = new Map<string, Registro>(nos.map((n) => [String(n['id']), n]));
  const inicio = entrada['inicio'];
  if (typeof inicio !== 'string' || !porId.has(inicio)) return [];
  const alcancados = new Set<string>([inicio]);
  const pilha = [inicio];
  while (pilha.length) {
    const atual = porId.get(pilha.pop()!);
    if (!atual) continue;
    for (const d of destinosDe(atual)) {
      if (!alcancados.has(d) && porId.has(d)) {
        alcancados.add(d);
        pilha.push(d);
      }
    }
  }
  return nos
    .filter((n) => !alcancados.has(String(n['id'])))
    .map((n) => `Nó "${curto(n['id'])}" não é alcançado a partir do início: o cliente nunca vai vê-lo.`);
}
