import type { SaveProgressRequest } from '@zerocast/contracts';
import { IsNumber, Max, Min } from 'class-validator';

/** Limite de sanidade (30 dias em segundos) para não estourar a coluna `integer`. */
const MAX_SECONDS = 2_592_000;

export class SaveProgressDto implements SaveProgressRequest {
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(MAX_SECONDS)
  positionSeconds!: number;
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(1)
  @Max(MAX_SECONDS)
  durationSeconds!: number;
}
