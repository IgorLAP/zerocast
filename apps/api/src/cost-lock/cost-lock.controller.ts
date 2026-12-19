import { Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { Roles, RolesGuard } from '../auth/roles.guard.js';
import { SessionGuard } from '../auth/session.guard.js';
import { CostLockService } from './cost-lock.service.js';

@Controller('admin/cost-lock')
export class CostLockController {
  constructor(private readonly costLock: CostLockService) {}

  @Post('release')
  @HttpCode(204)
  @UseGuards(SessionGuard, RolesGuard)
  @Roles('admin')
  release(): Promise<void> {
    return this.costLock.release();
  }
}
