import type { LoginRequest } from '@zerocast/contracts';
import { Transform } from 'class-transformer';
import { IsString, MaxLength, MinLength } from 'class-validator';
import { normalizeEmail } from './register.dto.js';

export class LoginDto implements LoginRequest {
  @Transform(normalizeEmail) @IsString() @MinLength(1) @MaxLength(254) email!: string;
  @IsString() @MinLength(1) @MaxLength(128) password!: string;
}
