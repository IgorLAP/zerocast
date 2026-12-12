import 'reflect-metadata';
import { configure } from '@codegenie/serverless-express';
import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2, Context } from 'aws-lambda';
import { loadEnv } from './config/env.js';
import { loadSecretsFromSsm } from './config/ssm.js';
import { createApp } from './create-app.js';

// Sem callback: o runtime nodejs24.x recusa handlers com 3 parâmetros (estilo callback).
// O handler do serverless-express 5 já é `async (event, context)`.
type LambdaHandler = (
  event: APIGatewayProxyEventV2,
  context: Context,
) => Promise<APIGatewayProxyResultV2>;

async function bootstrap(): Promise<LambdaHandler> {
  const prefix = process.env.SSM_PREFIX;
  if (prefix) Object.assign(process.env, await loadSecretsFromSsm(prefix));
  const app = await createApp(loadEnv());
  await app.init();
  // O .d.ts declara o Handler com callback, mas o serverless-express 5 implementa
  // `async function handler (event, context)` (src/configure.js).
  return configure({ app: app.getHttpAdapter().getInstance() }) as unknown as LambdaHandler;
}

// Uma única promessa: invocações concorrentes na partida a frio esperam a mesma inicialização.
let ready: Promise<LambdaHandler> | undefined;

function getReady(): Promise<LambdaHandler> {
  if (!ready) {
    const attempt = bootstrap();
    ready = attempt;
    // Falha na inicialização: libera para a próxima invocação tentar de novo (só se ainda for esta promessa).
    attempt.catch(() => {
      if (ready === attempt) ready = undefined;
    });
  }
  return ready;
}

export const handler: LambdaHandler = async (event, context) => (await getReady())(event, context);
