import type { PrismaService } from '../prisma/prisma.service';

/**
 * Atendimento humano: o bot fica calado para um cliente por este tempo depois de (a) uma mensagem MANUAL do dono
 * ou (b) um pedido de atendente (nó "atendente" do fluxo). Única fonte da regra: webhook, lista e estado usam esta função.
 */
export const HUMANO_ATIVO_MS = 4 * 3_600_000;

/** Instante mais antigo que ainda conta como atendimento humano ativo. */
export function inicioDoAtendimentoHumano(agora: Date): Date {
  return new Date(agora.getTime() - HUMANO_ATIVO_MS);
}

export interface SituacaoAtendimento {
  /** Até quando o bot fica calado para o cliente (null = bot liga). */
  ateEm: Date | null;
  /** Pediu atendente (dentro da janela) e o dono ainda não mandou nada depois do pedido. */
  pedidoPendente: boolean;
}

/**
 * Situação de cada telefone (só entram os que estão calados ou com pedido pendente). Regra:
 * - conta a última MANUAL enviada e o último pedido de atendente, cada um só se for mais recente que `botRetomadoEm`
 *   e não mais antigo que 4 h (a retomada vence um empate de milissegundo);
 * - `ateEm` = o mais recente deles + 4 h;
 * - pedido pendente = pedido válido sem MANUAL depois dele.
 * Duas consultas para qualquer quantidade de telefones (sem N+1).
 */
export async function situacaoDoAtendimento(prisma: PrismaService, telefones: string[], agora = new Date()): Promise<Map<string, SituacaoAtendimento>> {
  const resultado = new Map<string, SituacaoAtendimento>();
  if (!telefones.length) return resultado;
  const inicio = inicioDoAtendimentoHumano(agora);
  const [manuais, conversas] = await Promise.all([
    prisma.db.mensagemLog.groupBy({
      by: ['telefone'],
      where: { tipo: 'MANUAL', direcao: 'ENVIADA', telefone: { in: telefones }, createdAt: { gte: inicio } },
      _max: { createdAt: true },
    }),
    prisma.db.conversaBot.findMany({
      where: { telefone: { in: telefones } },
      select: { telefone: true, botRetomadoEm: true, atendenteSolicitadoEm: true },
    }),
  ]);
  const conversaDe = new Map(conversas.map((c) => [c.telefone, c]));
  // Retomada vence empate: um instante só conta se for estritamente depois de botRetomadoEm.
  const vale = (t: Date | null | undefined, retomada: Date | null | undefined): t is Date =>
    !!t && t >= inicio && (!retomada || t > retomada);

  for (const telefone of telefones) {
    const retomada = conversaDe.get(telefone)?.botRetomadoEm;
    const pedido = conversaDe.get(telefone)?.atendenteSolicitadoEm;
    const manualBruta = manuais.find((m) => m.telefone === telefone)?._max.createdAt;
    const manual = vale(manualBruta, retomada) ? manualBruta : null;
    const pedidoValido = vale(pedido, retomada) ? pedido : null;
    if (!manual && !pedidoValido) continue;
    const ultimo = [manual, pedidoValido].filter((d): d is Date => !!d).reduce((a, b) => (b > a ? b : a));
    resultado.set(telefone, {
      ateEm: new Date(ultimo.getTime() + HUMANO_ATIVO_MS),
      pedidoPendente: !!pedidoValido && (!manual || manual < pedidoValido),
    });
  }
  return resultado;
}
