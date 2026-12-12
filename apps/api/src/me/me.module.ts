import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { FilmsModule } from '../films/films.module.js';
import { MeController } from './me.controller.js';
import { ProgressService } from './progress.service.js';
import { WatchlistService } from './watchlist.service.js';

@Module({
  imports: [AuthModule, FilmsModule],
  controllers: [MeController],
  providers: [ProgressService, WatchlistService],
})
export class MeModule {}
