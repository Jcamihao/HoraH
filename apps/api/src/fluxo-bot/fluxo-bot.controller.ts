import { Body, Controller, Get, HttpCode, Post, Put } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Papel, type FluxoBotRespostaDto } from '@hora-h/shared';
import { Papeis } from '../common/decorators';
import { FluxoBotService } from './fluxo-bot.service';

/**
 * Editor do fluxo do bot (só DONO). Sem PermiteRestrito: com a assinatura bloqueada o bot não se edita.
 * O corpo do PUT é o fluxo inteiro; a validação é a de `validarFluxo` (shared), feita no service.
 */
@Papeis(Papel.DONO)
@Controller('bot/fluxo')
export class FluxoBotController {
  constructor(private readonly service: FluxoBotService) {}

  @Get()
  obter(): Promise<FluxoBotRespostaDto> {
    return this.service.obter();
  }

  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Put()
  salvarRascunho(@Body() corpo: unknown): Promise<FluxoBotRespostaDto> {
    return this.service.salvarRascunho(corpo);
  }

  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('publicar')
  publicar(): Promise<FluxoBotRespostaDto> {
    return this.service.publicar();
  }

  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('descartar')
  descartar(): Promise<FluxoBotRespostaDto> {
    return this.service.descartarRascunho();
  }

  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('padrao')
  padrao(): Promise<FluxoBotRespostaDto> {
    return this.service.voltarAoPadrao();
  }
}
