import { LambdaClient } from '@aws-sdk/client-lambda';
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { ENV, type Env } from '../config/env.js';
import { CostLockController } from './cost-lock.controller.js';
import { CostLockService } from './cost-lock.service.js';
import {
  AwsWorkerConcurrency,
  FakeWorkerConcurrency,
  WORKER_CONCURRENCY,
  type WorkerConcurrency,
} from './worker-concurrency.js';

function createWorkerConcurrency(env: Env): WorkerConcurrency {
  if (env.workerInvoker === 'aws') {
    // `loadEnv` exige WORKER_FUNCTION_NAME com o invoker `aws`.
    return new AwsWorkerConcurrency(new LambdaClient({}), env.workerFunctionName!);
  }
  return new FakeWorkerConcurrency();
}

@Module({
  imports: [AuthModule],
  controllers: [CostLockController],
  providers: [
    CostLockService,
    { provide: WORKER_CONCURRENCY, inject: [ENV], useFactory: createWorkerConcurrency },
  ],
})
export class CostLockModule {}
