import { Body, Controller, Delete, Get, HttpCode, Inject, Res, UseGuards } from '@nestjs/common';
import type { Me } from '@zerocast/contracts';
import type { Response } from 'express';
import { AuthService, toMe } from '../auth/auth.service.js';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { DeleteAccountDto } from '../auth/dto/delete-account.dto.js';
import { clearSessionCookies } from '../auth/session-cookie.js';
import { SessionGuard } from '../auth/session.guard.js';
import type { SessionUser } from '../auth/sessions.service.js';
import { ENV, type Env } from '../config/env.js';

@Controller('me')
@UseGuards(SessionGuard)
export class MeController {
  constructor(
    private readonly auth: AuthService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  @Get()
  me(@CurrentUser() user: SessionUser): Me {
    return toMe(user);
  }

  @Delete()
  @HttpCode(204)
  async remove(
    @CurrentUser() user: SessionUser,
    @Body() body: DeleteAccountDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.auth.deleteAccount(user, body.password);
    clearSessionCookies(res, this.env);
  }
}
