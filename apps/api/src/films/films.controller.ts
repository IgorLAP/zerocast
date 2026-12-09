import { Controller, Get, HttpException, HttpStatus, Param, Res } from '@nestjs/common';
import type { Film } from '@zerocast/contracts';
import type { Response } from 'express';
import { FilmsRepository } from './films.repository.js';

const PUBLIC_CACHE = 'public, max-age=60';

@Controller('films')
export class FilmsController {
  constructor(private readonly films: FilmsRepository) {}

  @Get()
  async list(@Res({ passthrough: true }) res: Response): Promise<Film[]> {
    const films = await this.films.list();
    res.setHeader('Cache-Control', PUBLIC_CACHE);
    return films;
  }

  @Get(':slug')
  async get(
    @Param('slug') slug: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Film> {
    const film = await this.films.findPublishedBySlug(slug);
    if (!film) {
      throw new HttpException(
        { code: 'not_found', message: 'Filme não encontrado.' },
        HttpStatus.NOT_FOUND,
      );
    }
    // Só respostas de sucesso são cacheáveis; o 404 não deve ficar em cache.
    res.setHeader('Cache-Control', PUBLIC_CACHE);
    return film;
  }
}
