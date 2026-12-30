import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpException,
  HttpStatus,
  Param,
  Patch,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Film } from '@zerocast/contracts';
import type { Response } from 'express';
import { Roles, RolesGuard } from '../auth/roles.guard.js';
import { SessionGuard } from '../auth/session.guard.js';
import { CreateFilmDto } from './dto/create-film.dto.js';
import { UpdateFilmDto } from './dto/update-film.dto.js';
import { FilmsRepository } from './films.repository.js';
import { SiteRevalidator } from './site-revalidator.js';

const PUBLIC_CACHE = 'public, max-age=60';

const notFound = () =>
  new HttpException({ code: 'not_found', message: 'Filme não encontrado.' }, HttpStatus.NOT_FOUND);

@Controller('films')
export class FilmsController {
  constructor(
    private readonly films: FilmsRepository,
    private readonly revalidator: SiteRevalidator,
  ) {}

  @Get()
  async list(@Res({ passthrough: true }) res: Response): Promise<Film[]> {
    const films = await this.films.list();
    res.setHeader('Cache-Control', PUBLIC_CACHE);
    return films;
  }

  @Post()
  @UseGuards(SessionGuard, RolesGuard)
  @Roles('admin')
  async create(@Body() dto: CreateFilmDto): Promise<Film> {
    if (await this.films.findBySlug(dto.slug)) {
      throw new BadRequestException({
        code: 'validation_failed',
        message: 'Já existe um filme com esse slug.',
      });
    }
    const film = await this.films.create(dto);
    // A Lambda congela ao responder: o aviso ao site precisa terminar antes (ADR 0020).
    await this.revalidator.revalidateCatalog();
    return film;
  }

  @Patch(':slug')
  @UseGuards(SessionGuard, RolesGuard)
  @Roles('admin')
  async update(@Param('slug') slug: string, @Body() dto: UpdateFilmDto): Promise<Film> {
    const film = await this.films.update(slug, dto);
    if (!film) throw notFound();
    await this.revalidator.revalidateCatalog();
    return film;
  }

  @Get(':slug')
  async get(@Param('slug') slug: string, @Res({ passthrough: true }) res: Response): Promise<Film> {
    const film = await this.films.findPublishedBySlug(slug);
    if (!film) {
      throw notFound();
    }
    // Só respostas de sucesso são cacheáveis; o 404 não deve ficar em cache.
    res.setHeader('Cache-Control', PUBLIC_CACHE);
    return film;
  }
}
