import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Logger,
  HttpException,
  NotFoundException,
  Post,
  type INestApplication,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { IsString } from 'class-validator';
import request from 'supertest';
import { AppModule } from '../app.module.js';
import { configureApp } from '../create-app.js';
import { testEnv } from '../testing/test-env.js';

class Dto {
  @IsString()
  name!: string;
}

@Controller('boom')
class BoomController {
  @Get('plain')
  plain() {
    throw new Error('x');
  }
  @Get('coded')
  coded() {
    throw new HttpException({ code: 'rate_limited', message: 'Muitas tentativas.' }, 429);
  }
  @Get('forbidden')
  forbidden() {
    throw new ForbiddenException();
  }
  @Get('missing')
  missing() {
    throw new NotFoundException();
  }
  @Get('teapot')
  teapot() {
    throw new HttpException('x', 418);
  }
  @Post('validate')
  validate(@Body() dto: Dto) {
    return dto;
  }
}

describe('ApiExceptionFilter', () => {
  let app: INestApplication;
  const origin = 'http://localhost:3000';

  beforeAll(async () => {
    Logger.overrideLogger(false);
    const env = testEnv();
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule.register(env)],
      controllers: [BoomController],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app, env);
    await app.init();
  });
  afterAll(async () => {
    await app.close();
  });

  it('esconde detalhes de erros desconhecidos', async () => {
    const res = await request(app.getHttpServer()).get('/boom/plain');
    expect(res.status).toBe(500);
    expect(res.body).toEqual({
      statusCode: 500,
      code: 'internal',
      message: 'Erro interno. Tente novamente.',
    });
  });

  it('preserva code e message de HttpException', async () => {
    const res = await request(app.getHttpServer()).get('/boom/coded');
    expect(res.status).toBe(429);
    expect(res.body).toEqual({
      statusCode: 429,
      code: 'rate_limited',
      message: 'Muitas tentativas.',
    });
  });

  it('mapeia 403 e 404 sem código explícito', async () => {
    const forbidden = await request(app.getHttpServer()).get('/boom/forbidden');
    expect(forbidden.body.code).toBe('forbidden');
    const missing = await request(app.getHttpServer()).get('/boom/missing');
    expect(missing.status).toBe(404);
    expect(missing.body.code).toBe('not_found');
  });

  it('trata status não mapeado como interno', async () => {
    const res = await request(app.getHttpServer()).get('/boom/teapot');
    expect(res.status).toBe(418);
    expect(res.body.code).toBe('internal');
  });

  it('converte erro de validação em 400 validation_failed', async () => {
    const res = await request(app.getHttpServer())
      .post('/boom/validate')
      .set('Origin', origin)
      .send({ name: 1, extra: true });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('validation_failed');
    expect(typeof res.body.message).toBe('string');
  });

  it('converte JSON malformado em 400 validation_failed', async () => {
    const res = await request(app.getHttpServer())
      .post('/boom/validate')
      .set('Origin', origin)
      .set('Content-Type', 'application/json')
      .send('{oops');
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('validation_failed');
  });
});
