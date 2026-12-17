import { Body, Controller, HttpCode, Inject, Post, Req, Res, UseGuards } from '@nestjs/common';
import type { Me } from '@zerocast/contracts';
import type { Request, Response } from 'express';
import { clientIp } from '../common/client-ip.js';
import { ENV, type Env } from '../config/env.js';
import { AuthService } from './auth.service.js';
import { CurrentUser } from './current-user.decorator.js';
import { ConfirmEmailDto } from './dto/confirm-email.dto.js';
import { ForgotPasswordDto } from './dto/forgot-password.dto.js';
import { LoginDto } from './dto/login.dto.js';
import { RegisterDto } from './dto/register.dto.js';
import { ResetPasswordDto } from './dto/reset-password.dto.js';
import { SESSION_COOKIE, clearSessionCookies, setSessionCookies } from './session-cookie.js';
import { SessionGuard } from './session.guard.js';
import type { SessionUser } from './sessions.service.js';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  @Post('register')
  @HttpCode(202)
  async register(@Body() body: RegisterDto, @Req() req: Request): Promise<Record<string, never>> {
    await this.auth.register(body.email, body.password, clientIp(req));
    return {};
  }

  @Post('confirm')
  @HttpCode(200)
  async confirm(
    @Body() body: ConfirmEmailDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Me> {
    const { me, session } = await this.auth.confirm(body.token);
    setSessionCookies(res, session.token, session.expiresAt, this.env);
    return me;
  }

  @Post('forgot-password')
  @HttpCode(202)
  async forgotPassword(
    @Body() body: ForgotPasswordDto,
    @Req() req: Request,
  ): Promise<Record<string, never>> {
    await this.auth.forgotPassword(body.email, clientIp(req));
    return {};
  }

  @Post('reset-password')
  @HttpCode(200)
  async resetPassword(
    @Body() body: ResetPasswordDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Me> {
    const { me, session } = await this.auth.resetPassword(body.token, body.password, clientIp(req));
    setSessionCookies(res, session.token, session.expiresAt, this.env);
    return me;
  }

  @Post('resend-confirmation')
  @UseGuards(SessionGuard)
  @HttpCode(202)
  async resend(@CurrentUser() user: SessionUser): Promise<Record<string, never>> {
    await this.auth.resendConfirmation(user);
    return {};
  }

  @Post('login')
  @HttpCode(200)
  async login(
    @Body() body: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Me> {
    const { me, session } = await this.auth.login(body.email, body.password, clientIp(req));
    setSessionCookies(res, session.token, session.expiresAt, this.env);
    return me;
  }

  @Post('logout')
  @HttpCode(204)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    const cookies = req.cookies as Record<string, unknown> | undefined;
    const token = cookies?.[SESSION_COOKIE];
    await this.auth.logout(typeof token === 'string' ? token : undefined);
    clearSessionCookies(res, this.env);
  }
}
