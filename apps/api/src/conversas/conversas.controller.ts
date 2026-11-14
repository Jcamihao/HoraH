import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Papel, type BotConversaDto, type ConversaResumoDto, type MensagemChatDto, type NaoLidasDto } from '@hora-h/shared';
import { Papeis, PermiteRestrito } from '../common/decorators';
import { ConversasService } from './conversas.service';
import { EnviarMensagemDto, HistoricoConversaDto } from './dto';

const LIMITE_PADRAO = 50;

/** Tela de conversas do WhatsApp (só DONO). Sem PermiteRestrito: com a assinatura bloqueada, nada disso funciona. */
@Papeis(Papel.DONO)
@Controller('conversas')
export class ConversasController {
  constructor(private readonly service: ConversasService) {}

  @Get()
  listar(): Promise<ConversaResumoDto[]> {
    return this.service.listar();
  }

  /** Antes de `:telefone` (senão "nao-lidas" seria lido como telefone). O front consulta a cada 8 s por aba: limite alto. */
  @Throttle({ default: { limit: 240, ttl: 60_000 } })
  @Get('nao-lidas')
  naoLidas(): Promise<NaoLidasDto> {
    return this.service.naoLidas();
  }

  /** Só estado de leitura: vale também no modo restrito (assinatura vencida). */
  @PermiteRestrito()
  @HttpCode(204)
  @Post(':telefone/lida')
  marcarLida(@Param('telefone') telefone: string): Promise<void> {
    return this.service.marcarLida(telefone);
  }

  @Get(':telefone')
  historico(@Param('telefone') telefone: string, @Query() q: HistoricoConversaDto): Promise<MensagemChatDto[]> {
    return this.service.historico(telefone, q.antes ? new Date(q.antes) : undefined, q.limite ?? LIMITE_PADRAO);
  }

  @Get(':telefone/bot')
  estadoBot(@Param('telefone') telefone: string): Promise<BotConversaDto> {
    return this.service.estadoBot(telefone);
  }

  @Post(':telefone/bot/retomar')
  retomarBot(@Param('telefone') telefone: string): Promise<BotConversaDto> {
    return this.service.retomarBot(telefone);
  }

  @Post(':telefone/mensagens')
  enviar(@Param('telefone') telefone: string, @Body() dto: EnviarMensagemDto): Promise<MensagemChatDto> {
    return this.service.enviar(telefone, dto.texto);
  }
}
