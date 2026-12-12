import type { DeleteAccountRequest } from '@zerocast/contracts';
import { IsString, MaxLength, MinLength } from 'class-validator';

export class DeleteAccountDto implements DeleteAccountRequest {
  @IsString() @MinLength(1) @MaxLength(128) password!: string;
}
