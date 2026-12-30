import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { FilmsController } from './films.controller.js';
import { FilmsRepository } from './films.repository.js';
import { SiteRevalidator } from './site-revalidator.js';

@Module({
  imports: [AuthModule],
  controllers: [FilmsController],
  providers: [FilmsRepository, SiteRevalidator],
  exports: [FilmsRepository],
})
export class FilmsModule {}
