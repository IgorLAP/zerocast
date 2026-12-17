import type { ForgotPasswordRequest } from '@zerocast/contracts';
import { Transform } from 'class-transformer';
import { IsEmail, MaxLength } from 'class-validator';
import { normalizeEmail } from './register.dto.js';

export class ForgotPasswordDto implements ForgotPasswordRequest {
  @Transform(normalizeEmail) @IsEmail() @MaxLength(254) email!: string;
}
