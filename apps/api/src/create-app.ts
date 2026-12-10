import { type INestApplication, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import cookieParser from 'cookie-parser';
import { AppModule } from './app.module.js';
import { ApiExceptionFilter } from './common/api-exception.filter.js';
import type { Env } from './config/env.js';

/** Middlewares, pipes e filtros globais (as guardas entram via `AppModule`). */
export function configureApp(app: INestApplication, env: Env): void {
  app.use(cookieParser());
  app.enableCors({ origin: env.corsOrigins, credentials: true, maxAge: 600 });
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
  );
  app.useGlobalFilters(new ApiExceptionFilter());
}

export async function createApp(env: Env): Promise<INestApplication> {
  const app = await NestFactory.create(AppModule.register(env), {
    logger: env.nodeEnv === 'test' ? false : undefined,
  });
  configureApp(app, env);
  await app.init();
  return app;
}
