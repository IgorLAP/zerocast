import { Controller, Get, Param, ParseUUIDPipe, Res, UseGuards } from '@nestjs/common';
import type { AdminOverview, AdminRunList, AdminRunView, AdminUsage } from '@zerocast/contracts';
import type { Response } from 'express';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { Roles, RolesGuard } from '../auth/roles.guard.js';
import { SessionGuard } from '../auth/session.guard.js';
import type { SessionUser } from '../auth/sessions.service.js';
import { runNotFound } from '../pipeline/pipeline.service.js';
import { AdminService } from './admin.service.js';

/** Leitura do painel admin: `demo_admin` vê tudo; a escrita fica nas rotas de `admin` só. */
@Controller('admin')
@UseGuards(SessionGuard, RolesGuard)
@Roles('admin', 'demo_admin')
export class AdminController {
  constructor(private readonly admin: AdminService) {}

  @Get('overview')
  overview(@Res({ passthrough: true }) res: Response): Promise<AdminOverview> {
    res.setHeader('Cache-Control', 'no-store');
    return this.admin.overview();
  }

  @Get('usage')
  usage(@Res({ passthrough: true }) res: Response): Promise<AdminUsage> {
    res.setHeader('Cache-Control', 'no-store');
    return this.admin.usage();
  }

  @Get('runs')
  runs(
    @CurrentUser() user: SessionUser,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AdminRunList> {
    res.setHeader('Cache-Control', 'no-store');
    return this.admin.runs(user);
  }

  @Get('runs/:id')
  run(
    @CurrentUser() user: SessionUser,
    @Param('id', new ParseUUIDPipe({ exceptionFactory: runNotFound })) id: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AdminRunView> {
    res.setHeader('Cache-Control', 'no-store');
    return this.admin.run(user, id);
  }
}
