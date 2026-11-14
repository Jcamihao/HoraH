import { Transform } from 'class-transformer';
import { IsISO8601, IsInt, IsOptional, IsString, Length, Matches, Max, Min } from 'class-validator';

export class HistoricoConversaDto {
  /** Cursor: traz só mensagens com `em` anterior a este instante (ISO). */
  @IsOptional() @IsISO8601({}, { message: 'Data de paginação inválida.' })
  antes?: string;

  @IsOptional() @Transform(({ value }) => (value === undefined ? undefined : Number(value)))
  @IsInt({ message: 'Limite inválido.' }) @Min(1, { message: 'Limite inválido.' }) @Max(100, { message: 'Limite inválido.' })
  limite?: number;
}

export class EnviarMensagemDto {
  @IsString({ message: 'Escreva uma mensagem para enviar.' })
  @Length(1, 2000, { message: 'A mensagem pode ter até 2000 caracteres.' })
  @Matches(/\S/, { message: 'Escreva uma mensagem para enviar.' })
  texto!: string;
}
