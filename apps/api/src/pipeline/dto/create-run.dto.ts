import type { CreatePipelineRunRequest } from '@zerocast/contracts';
import { IsString, MaxLength } from 'class-validator';

export class CreateRunDto implements CreatePipelineRunRequest {
  @IsString()
  @MaxLength(100)
  clipSlug!: string;
}
