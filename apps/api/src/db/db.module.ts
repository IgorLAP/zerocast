import { Global, Inject, Module, type OnApplicationShutdown } from '@nestjs/common';
import { ENV } from '../config/env.js';
import { createDatabase, type DatabaseHandle } from './create-database.js';

export type { Database } from './create-database.js';

export const DB = Symbol('DB');
const DB_HANDLE = Symbol('DB_HANDLE');

@Global()
@Module({
  providers: [
    { provide: DB_HANDLE, inject: [ENV], useFactory: createDatabase },
    { provide: DB, inject: [DB_HANDLE], useFactory: (handle: DatabaseHandle) => handle.db },
  ],
  exports: [DB],
})
export class DbModule implements OnApplicationShutdown {
  constructor(@Inject(DB_HANDLE) private readonly handle: DatabaseHandle) {}

  async onApplicationShutdown(): Promise<void> {
    await this.handle.pool.end();
  }
}
