import { Body, Controller, Delete, Get, Post, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../app.module.js';
import { configureApp } from '../create-app.js';
import { testEnv } from '../testing/test-env.js';

@Controller('probe')
class ProbeController {
  @Get()
  read() {
    return { ok: true };
  }
  @Post()
  write(@Body() body: unknown) {
    return { ok: true, body };
  }
  @Delete()
  remove() {
    return { ok: true };
  }
}

describe('CsrfGuard', () => {
  let app: INestApplication;
  const origin = 'http://localhost:3000';

  beforeAll(async () => {
    const env = testEnv();
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule.register(env)],
      controllers: [ProbeController],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app, env);
    await app.init();
  });
  afterAll(async () => {
    await app.close();
  });

  it('bloqueia POST sem Origin', async () => {
    const res = await request(app.getHttpServer()).post('/probe').send({ a: 1 });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('forbidden');
  });

  it('bloqueia Origin fora da lista', async () => {
    const res = await request(app.getHttpServer())
      .post('/probe')
      .set('Origin', 'https://evil.example')
      .send({ a: 1 });
    expect(res.status).toBe(403);
  });

  it('bloqueia corpo que não é JSON', async () => {
    const res = await request(app.getHttpServer())
      .post('/probe')
      .set('Origin', origin)
      .set('Content-Type', 'text/plain')
      .send('hello');
    expect(res.status).toBe(403);
  });

  it('aceita origem permitida com JSON', async () => {
    const res = await request(app.getHttpServer())
      .post('/probe')
      .set('Origin', origin)
      .send({ a: 1 });
    expect(res.status).toBe(201);
  });

  it('aceita método de escrita sem corpo e sem Content-Type', async () => {
    const res = await request(app.getHttpServer()).delete('/probe').set('Origin', origin);
    expect(res.status).toBe(200);
  });

  it('deixa GET sem Origin passar', async () => {
    const res = await request(app.getHttpServer()).get('/probe');
    expect(res.status).toBe(200);
  });
});
