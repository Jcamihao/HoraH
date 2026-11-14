import { BadRequestException, ConflictException, HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { normalizarWhatsapp, type BotConversaDto, type ConversaResumoDto, type MensagemChatDto, type NaoLidasDto } from '@hora-h/shared';
import { TenantContext } from '../common/tenant-context';
import { comTenant, PrismaService } from '../prisma/prisma.service';
import { inicioDoAtendimentoHumano, situacaoDoAtendimento } from '../whatsapp/humano-ativo';
import { WhatsappService } from '../whatsapp/whatsapp.service';

const MAX_CONVERSAS = 100;
const PREVIA_CHARS = 120;
const INTERVALO_ENVIO_MS = 2_000;
const MSG_SEM_CONEXAO = 'O WhatsApp do salão não está conectado.';
/** Anti-duplo toque: último envio aceito por salão. Em memória (uma instância da API). */
const ultimoEnvio = new Map<string, number>();
/** Relógio monotônico: ajuste do relógio do sistema não trava nem libera o limite. */
const relogio = (): number => performance.now();

const SELECAO_MSG = { id: true, direcao: true, tipo: true, texto: true, status: true, enviadaEm: true, createdAt: true, erro: true } as const;
type LinhaMsg = {
  id: string; direcao: 'ENVIADA' | 'RECEBIDA'; tipo: MensagemChatDto['tipo']; texto: string; status: MensagemChatDto['status'];
  enviadaEm: Date | null; createdAt: Date; erro: string | null;
};

/** Momento que a mensagem "aconteceu" para o painel: envio se já saiu, criação se não. */
const emDe = (m: { enviadaEm: Date | null; createdAt: Date }): Date => m.enviadaEm ?? m.createdAt;

function paraDto(m: LinhaMsg): MensagemChatDto {
  return { id: m.id, direcao: m.direcao, tipo: m.tipo, texto: m.texto, status: m.status, em: emDe(m).toISOString(), erro: m.erro };
}

function telefoneCanonico(bruto: string): string {
  const t = normalizarWhatsapp(bruto);
  if (!t) throw new BadRequestException('Telefone inválido.');
  return t;
}

/**
 * Tela de conversas (só dono). Conversa = mensagens_log agrupadas por telefone dentro do salão.
 * Tudo passa pelo cliente com tenant, então nunca enxerga o histórico de outro salão.
 */
@Injectable()
export class ConversasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenant: TenantContext,
    private readonly whatsapp: WhatsappService,
  ) {}

  /**
   * Uma linha por telefone (a mais recente), mais recente primeiro. O banco agrupa e corta nas 100 conversas
   * mais recentes (índice tenant+telefone+createdAt); só depois busca o texto da última de cada uma.
   */
  async listar(agora = new Date()): Promise<ConversaResumoDto[]> {
    const grupos = await this.prisma.db.mensagemLog.groupBy({
      by: ['telefone'],
      _max: { createdAt: true },
      orderBy: { _max: { createdAt: 'desc' } },
      take: MAX_CONVERSAS,
    });
    if (!grupos.length) return [];
    const ultimas = await this.prisma.db.mensagemLog.findMany({
      where: { OR: grupos.map((g) => ({ telefone: g.telefone, createdAt: g._max.createdAt! })) },
      orderBy: { createdAt: 'desc' },
      select: { telefone: true, direcao: true, texto: true, enviadaEm: true, createdAt: true },
    });
    const porTelefone = new Map<string, (typeof ultimas)[number]>();
    for (const m of ultimas) if (!porTelefone.has(m.telefone)) porTelefone.set(m.telefone, m); // empate de createdAt: fica a primeira
    const recentes = [...porTelefone.values()].sort((a, b) => emDe(b).getTime() - emDe(a).getTime());
    const telefones = recentes.map((m) => m.telefone);

    const clientes = await this.prisma.db.cliente.findMany({ where: { whatsapp: { in: telefones } }, select: { whatsapp: true, nome: true } });
    const nomes = new Map(clientes.map((c) => [c.whatsapp, c.nome]));
    const situacao = await situacaoDoAtendimento(this.prisma, telefones, agora);
    const naoLidas = await this.naoLidasPorTelefone(telefones);

    return recentes.map((m) => {
      const s = situacao.get(m.telefone);
      return {
        telefone: m.telefone,
        nome: nomes.get(m.telefone) ?? null,
        ultimaMensagem: m.texto.slice(0, PREVIA_CHARS),
        ultimaEm: emDe(m).toISOString(),
        ultimaDirecao: m.direcao,
        humanoAtivo: !!s?.ateEm,
        naoLidas: naoLidas.get(m.telefone)?.naoLidas ?? 0,
        atendentePendente: !!s?.pedidoPendente,
      };
    });
  }

  /**
   * Contador da pílula: mensagens RECEBIDA depois de `lidaEm` da conversa, de todas as conversas do salão.
   * `ultimaEntradaEm` e `ultimoPedidoEm` são cursores (só crescem): não dependem de terem sido lidas.
   */
  async naoLidas(agora = new Date()): Promise<NaoLidasDto> {
    const [porTelefone, agregado, pedidosRecentes] = await Promise.all([
      this.naoLidasPorTelefone(),
      this.prisma.db.conversaBot.aggregate({ _max: { atendenteSolicitadoEm: true } }),
      this.prisma.db.conversaBot.findMany({
        where: { atendenteSolicitadoEm: { gte: inicioDoAtendimentoHumano(agora) } }, select: { telefone: true },
      }),
    ]);
    const situacao = await situacaoDoAtendimento(this.prisma, pedidosRecentes.map((c) => c.telefone), agora);
    let total = 0;
    let ultimaEntrada: Date | null = null;
    for (const linha of porTelefone.values()) {
      total += linha.naoLidas;
      if (linha.ultima && (!ultimaEntrada || linha.ultima > ultimaEntrada)) ultimaEntrada = linha.ultima;
    }
    return {
      total,
      atendentePendente: [...situacao.values()].filter((s) => s.pedidoPendente).length,
      ultimaEntradaEm: ultimaEntrada?.toISOString() ?? null,
      ultimoPedidoEm: agregado._max.atendenteSolicitadoEm?.toISOString() ?? null,
    };
  }

  /** Dono leu a conversa: zera as não lidas dela. Idempotente. */
  async marcarLida(telefoneBruto: string, agora = new Date()): Promise<void> {
    const telefone = telefoneCanonico(telefoneBruto);
    await this.prisma.db.conversaLida.upsert({
      where: { estabelecimentoId_telefone: { estabelecimentoId: this.tenant.atual()!, telefone } },
      create: comTenant({ telefone, lidaEm: agora }),
      update: { lidaEm: agora },
    });
  }

  /** Uma consulta agregada por telefone (o salão vai explícito no SQL cru: o cliente escopado não cobre `$queryRaw`). */
  private async naoLidasPorTelefone(telefones?: string[]): Promise<Map<string, { naoLidas: number; ultima: Date | null }>> {
    const mapa = new Map<string, { naoLidas: number; ultima: Date | null }>();
    if (telefones && !telefones.length) return mapa;
    const filtro = telefones ? Prisma.sql`AND m."telefone" IN (${Prisma.join(telefones)})` : Prisma.empty;
    const linhas = await this.prisma.db.$queryRaw<{ telefone: string; naoLidas: number; ultima: Date | null }[]>`
      SELECT m."telefone",
             COUNT(*) FILTER (WHERE m."createdAt" > COALESCE(l."lidaEm", 'epoch'::timestamptz))::int AS "naoLidas",
             MAX(m."createdAt") AS "ultima"
      FROM "mensagens_log" m
      LEFT JOIN "conversas_lidas" l ON l."estabelecimentoId" = m."estabelecimentoId" AND l."telefone" = m."telefone"
      WHERE m."estabelecimentoId" = ${this.tenant.atual()!}::uuid AND m."direcao" = 'RECEBIDA' ${filtro}
      GROUP BY m."telefone"`;
    for (const l of linhas) mapa.set(l.telefone, { naoLidas: Number(l.naoLidas), ultima: l.ultima });
    return mapa;
  }

  async estadoBot(telefoneBruto: string): Promise<BotConversaDto> {
    const telefone = telefoneCanonico(telefoneBruto);
    const ate = (await situacaoDoAtendimento(this.prisma, [telefone])).get(telefone)?.ateEm ?? null;
    return { humanoAtivo: !!ate, ateEm: ate?.toISOString() ?? null };
  }

  async retomarBot(telefoneBruto: string): Promise<BotConversaDto> {
    const telefone = telefoneCanonico(telefoneBruto);
    const agora = new Date();
    await this.prisma.db.conversaBot.upsert({
      where: { estabelecimentoId_telefone: { estabelecimentoId: this.tenant.atual()!, telefone } },
      create: comTenant({ telefone, estado: 'MENU', dados: {}, botRetomadoEm: agora, atualizadaEm: agora }),
      update: { estado: 'MENU', dados: {}, botRetomadoEm: agora, atualizadaEm: agora },
    });
    return this.estadoBot(telefone);
  }

  /**
   * Mensagens mais recentes até `limite`, em ordem crescente de `em`. `antes` pagina para trás.
   * Duas consultas limitadas (uma por "tem envio" / "não tem envio") e junção em memória: a ordem por `em`
   * (enviadaEm ?? createdAt) sai exata e sem SQL cru.
   */
  async historico(telefoneBruto: string, antes: Date | undefined, limite: number): Promise<MensagemChatDto[]> {
    const telefone = telefoneCanonico(telefoneBruto);
    const [enviadas, pendentes] = await Promise.all([
      this.prisma.db.mensagemLog.findMany({
        where: { telefone, enviadaEm: antes ? { not: null, lt: antes } : { not: null } },
        orderBy: { enviadaEm: 'desc' }, take: limite, select: SELECAO_MSG,
      }),
      this.prisma.db.mensagemLog.findMany({
        where: { telefone, enviadaEm: null, ...(antes ? { createdAt: { lt: antes } } : {}) },
        orderBy: { createdAt: 'desc' }, take: limite, select: SELECAO_MSG,
      }),
    ]);
    const juntas = [...enviadas, ...pendentes].sort((a, b) => emDe(b).getTime() - emDe(a).getTime()).slice(0, limite);
    return juntas.reverse().map(paraDto);
  }

  /** Grava e despacha uma mensagem escrita pelo dono. 409 sem WhatsApp, 429 se veio colada na anterior. */
  async enviar(telefoneBruto: string, texto: string): Promise<MensagemChatDto> {
    const telefone = telefoneCanonico(telefoneBruto);
    const salaoId = this.tenant.atual()!;
    const conexao = await this.prisma.db.conexaoWhatsapp.findFirst();
    if (conexao?.status !== 'CONECTADA') throw new ConflictException(MSG_SEM_CONEXAO);

    const tique = relogio();
    const anterior = ultimoEnvio.get(salaoId);
    if (anterior !== undefined && tique - anterior < INTERVALO_ENVIO_MS) {
      throw new HttpException('Devagar: espere um instante para enviar de novo.', HttpStatus.TOO_MANY_REQUESTS);
    }
    // Reserva antes de qualquer await: dois toques ao mesmo tempo não passam os dois.
    ultimoEnvio.set(salaoId, tique);

    const chave = `manual:${telefone}:${Date.now()}:${randomUUID()}`;
    let enfileirou = false;
    try {
      enfileirou = await this.whatsapp.enfileirar({ telefone, texto: texto.trim(), tipo: 'MANUAL', chave, despacharJa: true });
    } finally {
      if (!enfileirou) ultimoEnvio.delete(salaoId);
    }
    if (!enfileirou) throw new ConflictException(MSG_SEM_CONEXAO);

    const msg = await this.prisma.db.mensagemLog.findFirstOrThrow({ where: { chave }, select: SELECAO_MSG });
    return paraDto(msg);
  }
}
