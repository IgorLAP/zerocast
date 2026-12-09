import { Module } from '@nestjs/common';
import { RateLimitService } from './rate-limit.service.js';
import { RolesGuard } from './roles.guard.js';
import { SessionGuard } from './session.guard.js';
import { SessionsService } from './sessions.service.js';

@Module({
  providers: [SessionsService, SessionGuard, RolesGuard, RateLimitService],
  exports: [SessionsService, SessionGuard, RolesGuard, RateLimitService],
})
export class AuthModule {}
