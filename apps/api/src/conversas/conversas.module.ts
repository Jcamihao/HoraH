import { Module } from '@nestjs/common';
import { WhatsappNucleoModule } from '../whatsapp/whatsapp-nucleo.module';
import { ConversasController } from './conversas.controller';
import { ConversasService } from './conversas.service';

/** Só usa o núcleo do WhatsApp (envio e fila). Não importa o WhatsappModule: sem ciclo. */
@Module({
  imports: [WhatsappNucleoModule],
  controllers: [ConversasController],
  providers: [ConversasService],
})
export class ConversasModule {}
