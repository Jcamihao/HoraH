import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { FLUXO_PADRAO, validarFluxo, type Fluxo, type FluxoBotRespostaDto } from '@hora-h/shared';
import { TenantContext } from '../common/tenant-context';
import { comTenant, PrismaService } from '../prisma/prisma.service';

const MAX_ERROS_NA_RESPOSTA = 10;

/** Fluxo que o dono vê e edita. Chamado só pela rota do dono; o bot lê `publicado` (parte 2 do fluxo). */
@Injectable()
export class FluxoBotService {
  private readonly logger = new Logger(FluxoBotService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenant: TenantContext,
  ) {}

  /** Rascunho, se houver; senão o publicado; senão o padrão. */
  async obter(): Promise<FluxoBotRespostaDto> {
    return this.resposta(await this.registro());
  }

  /** O cliente recebe somente o publicado, validado novamente mesmo se o banco foi alterado fora da API. */
  async publicadoParaBot(): Promise<Fluxo> {
    const registro = await this.prisma.db.fluxoBot.findFirst({ select: { publicado: true } });
    if (registro?.publicado == null) return structuredClone(FLUXO_PADRAO);
    if (validarFluxo(registro.publicado).length) {
      this.logger.error('Fluxo publicado inválido; usando o padrão.');
      return structuredClone(FLUXO_PADRAO);
    }
    return structuredClone(registro.publicado) as unknown as Fluxo;
  }

  /** Valida e salva o rascunho. Não muda o que o cliente recebe. */
  async salvarRascunho(corpo: unknown): Promise<FluxoBotRespostaDto> {
    const fluxo = this.validar(corpo);
    const json = fluxo as unknown as Prisma.InputJsonValue;
    await this.prisma.db.fluxoBot.upsert({
      where: { estabelecimentoId: this.tenant.atual()! },
      create: comTenant({ rascunho: json }),
      update: { rascunho: json },
    });
    return this.obter();
  }

  /** Valida o rascunho e copia para o publicado (o que o bot passa a usar). */
  async publicar(): Promise<FluxoBotRespostaDto> {
    const reg = await this.registro();
    if (!reg?.rascunho) throw new BadRequestException('Não há alterações para publicar.');
    const fluxo = this.validar(reg.rascunho);
    await this.prisma.db.fluxoBot.updateMany({
      where: {},
      data: { publicado: fluxo as unknown as Prisma.InputJsonValue, publicadoEm: new Date(), rascunho: Prisma.DbNull },
    });
    return this.obter();
  }

  /** Apaga o rascunho: volta ao que está publicado. */
  async descartarRascunho(): Promise<FluxoBotRespostaDto> {
    await this.prisma.db.fluxoBot.updateMany({ where: {}, data: { rascunho: Prisma.DbNull } });
    return this.obter();
  }

  /** Volta ao fluxo padrão do código: apaga publicado e rascunho. */
  async voltarAoPadrao(): Promise<FluxoBotRespostaDto> {
    await this.prisma.db.fluxoBot.updateMany({
      where: {},
      data: { publicado: Prisma.DbNull, publicadoEm: null, rascunho: Prisma.DbNull },
    });
    return this.obter();
  }

  private registro() {
    return this.prisma.db.fluxoBot.findFirst({ select: { rascunho: true, publicado: true, publicadoEm: true } });
  }

  private resposta(reg: { rascunho: unknown; publicado: unknown; publicadoEm: Date | null } | null): FluxoBotRespostaDto {
    const fluxo = (reg?.rascunho ?? reg?.publicado ?? structuredClone(FLUXO_PADRAO)) as Fluxo;
    return {
      fluxo,
      temRascunho: !!reg?.rascunho,
      publicadoEm: reg?.publicado ? reg.publicadoEm?.toISOString() ?? null : null,
      usandoPadrao: !reg?.publicado,
    };
  }

  private validar(corpo: unknown): Fluxo {
    const erros = validarFluxo(corpo);
    if (erros.length) {
      const resto = erros.length > MAX_ERROS_NA_RESPOSTA ? ` (e mais ${erros.length - MAX_ERROS_NA_RESPOSTA} erros)` : '';
      throw new BadRequestException(`O fluxo tem erros: ${erros.slice(0, MAX_ERROS_NA_RESPOSTA).join(' ')}${resto}`);
    }
    return corpo as Fluxo;
  }
}
