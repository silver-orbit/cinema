import express from 'express';
import helmet from 'helmet';
import type { Logger } from 'pino';
import {
  createErrorHandler,
  createHttpLogger,
  createRateLimit,
  importServicePublicKey,
  notFoundHandler,
} from '@repo/backend';
import { SERVICE_NAME, type Env } from './config';
import { mountEndpoints, API_PREFIX, type Endpoint } from '@repo/backend/internal-http';
import type { WebhookRoute } from './http/webhooks.routes';
import { MODULE_ERROR_HTTP_STATUS } from './payments.errors';

export type AppDeps = {
  env: Env;
  logger: Logger;
  endpoints: Endpoint[];
  webhooks?: WebhookRoute[];
};
export function createApp({ env, logger, endpoints, webhooks = [] }: AppDeps) {
  const app = express();

  app.set('trust proxy', env.TRUST_PROXY);
  app.use(createHttpLogger(logger));
  app.use(helmet());
  app.use(express.json({ limit: '100kb' }));

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: SERVICE_NAME });
  });

  app.use(API_PREFIX, createRateLimit({ limit: env.RATE_LIMIT_PER_MINUTE }));
  if (webhooks.length > 0) {
    app.use('/webhooks', createRateLimit({ limit: env.RATE_LIMIT_PER_MINUTE }));
    for (const webhook of webhooks) {
      app.post(webhook.path, webhook.handler);
    }
  }

  mountEndpoints(app, endpoints, {
    audience: SERVICE_NAME,
    trustedKeys: { api: importServicePublicKey(env.API_SERVICE_PUBLIC_KEY) },
    nodeEnv: env.NODE_ENV,
  });

  app.use(notFoundHandler);
  app.use(createErrorHandler(MODULE_ERROR_HTTP_STATUS));

  return app;
}
