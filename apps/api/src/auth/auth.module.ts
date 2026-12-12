import { Module } from '@nestjs/common';
import { MailModule } from '../mail/mail.module.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { RateLimitService } from './rate-limit.service.js';
import { RolesGuard } from './roles.guard.js';
import { SessionGuard } from './session.guard.js';
import { SessionsService } from './sessions.service.js';

@Module({
  imports: [MailModule],
  controllers: [AuthController],
  providers: [SessionsService, SessionGuard, RolesGuard, RateLimitService, AuthService],
  exports: [SessionsService, SessionGuard, RolesGuard, RateLimitService, AuthService],
})
export class AuthModule {}
