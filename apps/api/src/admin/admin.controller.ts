import { Controller, Get, Res, UseGuards } from '@nestjs/common';
import type { AdminOverview, AdminUsage } from '@zerocast/contracts';
import type { Response } from 'express';
import { Roles, RolesGuard } from '../auth/roles.guard.js';
import { SessionGuard } from '../auth/session.guard.js';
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
}
