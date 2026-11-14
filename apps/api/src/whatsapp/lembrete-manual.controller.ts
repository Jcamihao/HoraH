import { Controller, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { Papel, type LembreteManualDto } from '@hora-h/shared';
import { Papeis, UsuarioAtual, UsuarioAutenticado } from '../common/decorators';
import { escopoDoProfissional } from '../agenda/escopo';
import { LembretesService } from './lembretes.service';

/**
 * "Enviar lembrete agora" (painel). Fica no WhatsappModule para não criar import circular com o AgendaModule.
 * Sem PermiteRestrito: com a assinatura bloqueada, o lembrete não sai.
 */
@Papeis(Papel.DONO, Papel.PROFISSIONAL)
@Controller('agenda/agendamentos')
export class LembreteManualController {
  constructor(private readonly lembretes: LembretesService) {}

  @HttpCode(200)
  @Post(':id/lembrete')
  async enviar(@UsuarioAtual() u: UsuarioAutenticado, @Param('id', ParseUUIDPipe) id: string): Promise<LembreteManualDto> {
    await this.lembretes.enviarManual(id, escopoDoProfissional(u));
    return { enfileirado: true };
  }
}
