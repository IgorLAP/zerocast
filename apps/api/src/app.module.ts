import { type DynamicModule, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AdminModule } from './admin/admin.module.js';
import { AuthModule } from './auth/auth.module.js';
import { CsrfGuard } from './common/csrf.guard.js';
import { OriginSecretGuard } from './common/origin-secret.guard.js';
import { ENV, type Env } from './config/env.js';
import { CostLockModule } from './cost-lock/cost-lock.module.js';
import { DbModule } from './db/db.module.js';
import { FilmsModule } from './films/films.module.js';
import { HealthController } from './health/health.controller.js';
import { MeModule } from './me/me.module.js';
import { PipelineModule } from './pipeline/pipeline.module.js';

@Module({})
export class AppModule {
  static register(env: Env): DynamicModule {
    return {
      module: AppModule,
      global: true,
      imports: [
        DbModule,
        AuthModule,
        FilmsModule,
        MeModule,
        PipelineModule,
        CostLockModule,
        AdminModule,
      ],
      controllers: [HealthController],
      providers: [
        { provide: ENV, useValue: env },
        { provide: APP_GUARD, useClass: OriginSecretGuard },
        { provide: APP_GUARD, useClass: CsrfGuard },
      ],
      exports: [ENV],
    };
  }
}
