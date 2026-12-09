import 'reflect-metadata';
import { configure } from '@codegenie/serverless-express';
import type {
  APIGatewayProxyEventV2,
  APIGatewayProxyResultV2,
  Callback,
  Context,
  Handler,
} from 'aws-lambda';
import { loadEnv } from './config/env.js';
import { loadSecretsFromSsm } from './config/ssm.js';
import { createApp } from './create-app.js';

type LambdaHandler = Handler<APIGatewayProxyEventV2, APIGatewayProxyResultV2>;

async function bootstrap(): Promise<LambdaHandler> {
  const prefix = process.env.SSM_PREFIX;
  if (prefix) Object.assign(process.env, await loadSecretsFromSsm(prefix));
  const app = await createApp(loadEnv());
  await app.init();
  return configure({ app: app.getHttpAdapter().getInstance() }) as LambdaHandler;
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

export const handler = async (
  event: APIGatewayProxyEventV2,
  context: Context,
  callback: Callback<APIGatewayProxyResultV2>,
): Promise<APIGatewayProxyResultV2> =>
  (await (
    await getReady()
  )(event, context, callback)) as APIGatewayProxyResultV2;
