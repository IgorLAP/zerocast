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
  @Get('big')
  big() {
    throw Object.assign(new Error('too large'), { status: 413 });
  }
  @Get('conflict')
  conflict() {
    throw new HttpException('x', 409);
  }
  @Get('unprocessable')
  unprocessable() {
    throw new HttpException('x', 422);
  }
  @Get('unavailable')
  unavailable() {
    throw new HttpException('x', 503);
  }
  @Post('validate')
  validate(@Body() dto: Dto) {
    return dto;
  }
}

describe('ApiExceptionFilter', () => {
  let app: INestApplication;
  let logSpy: ReturnType<typeof vi.spyOn>;
  const origin = 'http://localhost:3000';

  beforeAll(async () => {
    logSpy = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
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
    logSpy.mockRestore();
    await app.close();
  });

  it('esconde detalhes de erros desconhecidos', async () => {
    const res = await request(app.getHttpServer()).get('/boom/plain');
    expect(res.status).toBe(500);
    expect(logSpy).toHaveBeenCalled();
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

  it('nunca chama de interno um 4xx não mapeado', async () => {
    for (const [path, status] of [
      ['teapot', 418],
      ['conflict', 409],
      ['unprocessable', 422],
    ] as const) {
      const res = await request(app.getHttpServer()).get(`/boom/${path}`);
      expect(res.status).toBe(status);
      expect(res.body.code).toBe('validation_failed');
      expect(res.body.message).not.toMatch(/interno/i);
    }
  });

  it('respeita status 4xx de erros do body-parser', async () => {
    const res = await request(app.getHttpServer()).get('/boom/big');
    expect(res.status).toBe(413);
    expect(res.body).toEqual({
      statusCode: 413,
      code: 'validation_failed',
      message: 'Requisição grande demais.',
    });
  });

  it('registra 5xx de HttpException', async () => {
    logSpy.mockClear();
    const res = await request(app.getHttpServer()).get('/boom/unavailable');
    expect(res.status).toBe(503);
    expect(res.body.code).toBe('internal');
    expect(logSpy).toHaveBeenCalledTimes(1);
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
