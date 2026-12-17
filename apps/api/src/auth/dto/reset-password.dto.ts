import type { ResetPasswordRequest } from '@zerocast/contracts';
import { IsString, MaxLength, MinLength } from 'class-validator';

export class ResetPasswordDto implements ResetPasswordRequest {
  @IsString() @MinLength(1) @MaxLength(200) token!: string;
  @IsString() @MinLength(10) @MaxLength(128) password!: string;
}
