import type { ConfirmEmailRequest } from '@zerocast/contracts';
import { IsString, MaxLength, MinLength } from 'class-validator';

export class ConfirmEmailDto implements ConfirmEmailRequest {
  @IsString() @MinLength(1) @MaxLength(200) token!: string;
}
