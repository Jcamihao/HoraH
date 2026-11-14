import { Module } from '@nestjs/common';
import { FluxoBotController } from './fluxo-bot.controller';
import { FluxoBotService } from './fluxo-bot.service';

/** Editor do fluxo do bot. Usa só o PrismaService (global) e o TenantContext. */
@Module({
  controllers: [FluxoBotController],
  providers: [FluxoBotService],
  exports: [FluxoBotService],
})
export class FluxoBotModule {}
