import { Module } from '@nestjs/common';
import { FilmsController } from './films.controller.js';
import { FilmsRepository } from './films.repository.js';

@Module({
  controllers: [FilmsController],
  providers: [FilmsRepository],
  exports: [FilmsRepository],
})
export class FilmsModule {}
