import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Me, WatchProgress, WatchlistItem } from '@zerocast/contracts';
import type { Response } from 'express';
import { AuthService, toMe } from '../auth/auth.service.js';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { DeleteAccountDto } from '../auth/dto/delete-account.dto.js';
import { clearSessionCookies } from '../auth/session-cookie.js';
import { SessionGuard } from '../auth/session.guard.js';
import type { SessionUser } from '../auth/sessions.service.js';
import { ENV, type Env } from '../config/env.js';
import { SaveProgressDto } from './dto/save-progress.dto.js';
import { ProgressService } from './progress.service.js';
import { WatchlistService } from './watchlist.service.js';

@Controller('me')
@UseGuards(SessionGuard)
export class MeController {
  constructor(
    private readonly auth: AuthService,
    private readonly progress: ProgressService,
    private readonly watchlist: WatchlistService,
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

  @Post('demo-admin')
  @HttpCode(200)
  enterDemoAdmin(@CurrentUser() user: SessionUser): Promise<Me> {
    return this.auth.setDemoAdmin(user, true);
  }

  @Delete('demo-admin')
  leaveDemoAdmin(@CurrentUser() user: SessionUser): Promise<Me> {
    return this.auth.setDemoAdmin(user, false);
  }

  @Get('progress')
  listProgress(@CurrentUser() user: SessionUser): Promise<WatchProgress[]> {
    return this.progress.list(user.id);
  }

  @Put('progress/:slug')
  @HttpCode(204)
  async saveProgress(
    @CurrentUser() user: SessionUser,
    @Param('slug') slug: string,
    @Body() body: SaveProgressDto,
  ): Promise<void> {
    await this.progress.save(user.id, slug, body);
  }

  @Get('list')
  listWatchlist(@CurrentUser() user: SessionUser): Promise<WatchlistItem[]> {
    return this.watchlist.list(user.id);
  }

  @Put('list/:slug')
  @HttpCode(204)
  async addToWatchlist(
    @CurrentUser() user: SessionUser,
    @Param('slug') slug: string,
  ): Promise<void> {
    await this.watchlist.add(user.id, slug);
  }

  @Delete('list/:slug')
  @HttpCode(204)
  async removeFromWatchlist(
    @CurrentUser() user: SessionUser,
    @Param('slug') slug: string,
  ): Promise<void> {
    await this.watchlist.remove(user.id, slug);
  }
}
