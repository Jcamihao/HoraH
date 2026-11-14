import type { FaixaHorario } from './horario';
import type { ConfirmacaoAgendamento, OrigemAgendamento, StatusAgendamento } from './agenda';
import { CODIGO_FAIXA_MUDA, type StatusCobranca } from './assinatura';
import type { Papel, StatusAssinatura } from './papel';

export interface UsuarioLogado {
  id: string;
  nome: string;
  email: string;
  papel: Papel;
  estabelecimentoId: string;
  profissionalId: string | null;
}

export interface SessaoResposta {
  accessToken: string;
  /** Segundos até o access token expirar. */
  expiraEmSeg: number;
  usuario: UsuarioLogado;
}

export interface EstabelecimentoDto {
  id: string;
  nome: string;
  slug: string;
  fusoHorario: string;
  antecedenciaMinMin: number;
  prazoCancelamentoMin: number;
  onboardingConcluido: boolean;
  /** Nulo para profissional: assinatura é assunto do dono. */
  assinatura: { status: StatusAssinatura; acesso: 'LIBERADO' | 'RESTRITO'; testeFimEm: string | null; toleranciaFimEm: string | null } | null;
  /** Recebe e-mail quando alguém marca ou cancela um horário. */
  emailAgendamentos: boolean;
}

export interface ProfissionalDto {
  id: string;
  nome: string;
  ativo: boolean;
  temUsuario: boolean;
  servicos: { servicoId: string; nome: string; duracaoMin: number; precoCentavos: number; ativo: boolean }[];
  horarios: FaixaHorario[];
}

export interface ServicoDto {
  id: string;
  nome: string;
  duracaoMin: number;
  ativo: boolean;
}

export interface ConviteCriadoDto {
  token: string;
  /** Link completo para o dono enviar ao profissional (mostrado só nesta resposta). */
  link: string;
  expiraEm: string;
}

export interface ConvitePreviaDto {
  estabelecimento: string;
  profissional: string;
}

export interface ErroApi {
  statusCode: number;
  message: string | string[];
  error?: string;
}

/** Um horário livre: `inicio` é o instante em UTC (ISO), `hora` já vem no fuso do salão ("14:30"). */
export interface SlotDto {
  inicio: string;
  hora: string;
}

export interface DiaDisponivelDto {
  /** Data no fuso do salão, "YYYY-MM-DD". */
  data: string;
  livre: boolean;
}

export interface AgendamentoDto {
  id: string;
  inicio: string;
  fim: string;
  status: StatusAgendamento;
  confirmacao: ConfirmacaoAgendamento;
  origem: OrigemAgendamento;
  precoCentavos: number;
  duracaoMin: number;
  profissional: { id: string; nome: string };
  servico: { id: string; nome: string };
  cliente: { id: string; nome: string; whatsapp: string };
  /** O lembrete já foi entregue no WhatsApp do cliente. */
  lembreteEntregue: boolean;
}

export interface BloqueioDto {
  id: string;
  profissionalId: string;
  inicio: string;
  fim: string;
  motivo: string | null;
}

export interface BloqueioCriadoDto extends BloqueioDto {
  /** Quantos agendamentos já marcados caem dentro do bloqueio (continuam marcados; o dono decide). */
  agendamentosAfetados: number;
}

export interface AgendaDto {
  agendamentos: AgendamentoDto[];
  bloqueios: BloqueioDto[];
}

export interface ProfissionalPublicoDto {
  id: string;
  nome: string;
  servicos: { servicoId: string; nome: string; duracaoMin: number; precoCentavos: number }[];
}

export interface SalaoPublicoDto {
  nome: string;
  slug: string;
  fusoHorario: string;
  horizonteDias: number;
  /** Falso quando a assinatura do salão está bloqueada: a página mostra que a agenda está fechada. */
  aceitaAgendamentos: boolean;
  profissionais: ProfissionalPublicoDto[];
}

/** O que o cliente final vê do próprio agendamento (página com link único). */
export interface MeuAgendamentoDto {
  inicio: string;
  fim: string;
  status: StatusAgendamento;
  precoCentavos: number;
  duracaoMin: number;
  clienteNome: string;
  salao: { nome: string; slug: string; fusoHorario: string };
  profissional: { id: string; nome: string };
  servico: { id: string; nome: string };
  /** Último instante em que o cliente ainda pode cancelar/remarcar sozinho. */
  limiteAlteracao: string;
  /** Agendado, no futuro e dentro do prazo: pode cancelar e remarcar. */
  podeAlterar: boolean;
  confirmacao: ConfirmacaoAgendamento;
  /** Agendado, no futuro e ainda sem confirmação: mostra o botão de confirmar presença. */
  podeConfirmar: boolean;
}

export interface AgendamentoCriadoPublicoDto extends MeuAgendamentoDto {
  /** Token do link único; o front monta /agendamento/{token}. */
  token: string;
}

export interface CobrancaDto {
  id: string;
  valorCentavos: number;
  /** "YYYY-MM-DD" */
  vencimento: string;
  status: StatusCobranca;
  pagaEm: string | null;
  /** Página do Asaas onde o dono paga (Pix, cartão ou boleto). */
  url: string | null;
}

/** Tela de assinatura do dono. `acesso` já considera o relógio: não depende de o job ter rodado. */
export interface AssinaturaDetalheDto {
  status: StatusAssinatura;
  /** RESTRITO = novos agendamentos bloqueados e painel só para consulta. */
  acesso: 'LIBERADO' | 'RESTRITO';
  testeFimEm: string | null;
  toleranciaFimEm: string | null;
  profissionaisAtivos: number;
  /** Faixa e valor pelo número de profissionais ativos agora. */
  faixa: number;
  valorCentavos: number;
  /** Já existe assinatura criada no Asaas. */
  contratada: boolean;
  /** Faixa e valor da assinatura no Asaas (valem a partir da próxima cobrança). */
  faixaContratada: number | null;
  valorContratadoCentavos: number | null;
  proximaCobrancaEm: string | null;
  cancelaEm: string | null;
  pagamentoUrl: string | null;
  cobrancas: CobrancaDto[];
  /** Falso quando a chave do Asaas não está configurada neste ambiente. */
  cobrancaConfigurada: boolean;
}

export interface FaixaMudaDto {
  code: typeof CODIGO_FAIXA_MUDA;
  message: string;
  de: { faixa: number; valorCentavos: number };
  para: { faixa: number; valorCentavos: number };
}

export type TipoNotificacao = 'novo_agendamento' | 'cancelamento' | 'cancelamento_automatico' | 'lembrete_sem_entrega' | 'whatsapp_caiu';

export interface NotificacaoDto {
  id: string;
  tipo: TipoNotificacao;
  titulo: string;
  corpo: string;
  agendamentoId: string | null;
  lida: boolean;
  criadaEm: string;
}

export interface NotificacoesDto {
  naoLidas: number;
  itens: NotificacaoDto[];
}

export interface ConexaoWhatsappDto {
  /** Falso quando o WhatsApp não está configurado neste ambiente. */
  configurado: boolean;
  status: 'DESCONECTADA' | 'AGUARDANDO_QR' | 'CONECTADA';
  conectadoEm: string | null;
  ultimaQuedaEm: string | null;
  /** Mensagens esperando para sair (lembretes, confirmações). */
  naFila: number;
}

export interface QrWhatsappDto {
  status: ConexaoWhatsappDto['status'];
  /** Imagem PNG (data URL) do QR code, só enquanto aguarda a leitura. */
  qrImagem: string | null;
}

/** Resposta de `POST agenda/agendamentos/:id/lembrete`: o lembrete manual foi para a fila e sai na hora. */
export interface LembreteManualDto {
  enfileirado: true;
}

/** Uma conversa de WhatsApp do salão (mensagens agrupadas por telefone). `GET /api/conversas`. */
export interface ConversaResumoDto {
  /** Forma canônica, ex. "5511999998888". */
  telefone: string;
  /** Nome do cliente se o telefone bater com um cliente do salão. */
  nome: string | null;
  /** Texto da última mensagem, cortado em 120 caracteres. */
  ultimaMensagem: string;
  /** ISO: enviadaEm ?? createdAt da última mensagem. */
  ultimaEm: string;
  ultimaDirecao: 'ENVIADA' | 'RECEBIDA';
  /** O dono falou com ele nas últimas 4 h (ou pediu atendente): o bot está calado. */
  humanoAtivo: boolean;
  /** Mensagens recebidas depois da última leitura do dono nesta conversa. */
  naoLidas: number;
  /** O cliente pediu atendente e o dono ainda não respondeu. */
  atendentePendente: boolean;
}

/** Contador da pílula "Conversas". `GET /api/conversas/nao-lidas`. */
export interface NaoLidasDto {
  /** Mensagens recebidas não lidas, de todas as conversas do salão. */
  total: number;
  /** Quantas conversas têm pedido de atendente sem resposta do dono. */
  atendentePendente: number;
  /** ISO da mensagem recebida mais recente do salão (cursor: só cresce). */
  ultimaEntradaEm: string | null;
  /** ISO do pedido de atendente mais recente do salão (cursor: só cresce). */
  ultimoPedidoEm: string | null;
}

/** Uma mensagem do histórico de conversa. `GET /api/conversas/:telefone`. */
export interface MensagemChatDto {
  id: string;
  direcao: 'ENVIADA' | 'RECEBIDA';
  tipo: 'CONFIRMACAO' | 'LEMBRETE' | 'CANCELAMENTO_AUTOMATICO' | 'BOT' | 'MANUAL';
  texto: string;
  status: 'NA_FILA' | 'ENVIADA' | 'ENTREGUE' | 'LIDA' | 'FALHOU';
  /** ISO: enviadaEm ?? createdAt. */
  em: string;
  erro: string | null;
}

/** Estado do atendimento humano para um cliente. */
export interface BotConversaDto {
  humanoAtivo: boolean;
  ateEm: string | null;
}
