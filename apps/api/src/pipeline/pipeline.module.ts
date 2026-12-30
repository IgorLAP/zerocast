import { LambdaClient } from '@aws-sdk/client-lambda';
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { ENV, type Env } from '../config/env.js';
import { DB, type Database } from '../db/db.module.js';
import { PipelineController } from './pipeline.controller.js';
import { PipelineService } from './pipeline.service.js';
import {
  AwsWorkerInvoker,
  FakeWorkerInvoker,
  WORKER_INVOKER,
  type WorkerInvoker,
} from './worker-invoker.js';

function createWorkerInvoker(env: Env, db: Database): WorkerInvoker {
  if (env.workerInvoker === 'aws') {
    // `loadEnv` exige WORKER_FUNCTION_NAME com o invoker `aws`.
    return new AwsWorkerInvoker(new LambdaClient({}), env.workerFunctionName!);
  }
  return new FakeWorkerInvoker(db, env.fakeWorkerAutocomplete);
}

@Module({
  imports: [AuthModule],
  controllers: [PipelineController],
  providers: [
    PipelineService,
    { provide: WORKER_INVOKER, inject: [ENV, DB], useFactory: createWorkerInvoker },
  ],
  exports: [PipelineService],
})
export class PipelineModule {}
