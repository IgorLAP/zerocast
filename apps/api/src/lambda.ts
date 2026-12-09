import 'reflect-metadata';
import { configure } from '@codegenie/serverless-express';
import { loadEnv } from './config/env.js';
import { loadSecretsFromSsm } from './config/ssm.js';
import { createApp } from './create-app.js';

type LambdaHandler = (event: unknown, context: unknown, callback: unknown) => Promise<unknown>;

async function bootstrap(): Promise<LambdaHandler> {
  const prefix = process.env.SSM_PREFIX;
  if (prefix) Object.assign(process.env, await loadSecretsFromSsm(prefix));
  const app = await createApp(loadEnv());
  await app.init();
  return configure({ app: app.getHttpAdapter().getInstance() }) as unknown as LambdaHandler;
}

// Uma única promessa: invocações concorrentes na partida a frio esperam a mesma inicialização.
let ready: Promise<LambdaHandler> | undefined;

export const handler: LambdaHandler = async (event, context, callback) => {
  ready ??= bootstrap();
  try {
    return await (
      await ready
    )(event, context, callback);
  } catch (error) {
    // Se a inicialização falhar, a próxima invocação tenta de novo.
    if (ready) ready = undefined;
    throw error;
  }
};
