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
import { mountEndpoints, INTERNAL_PREFIX, type Endpoint } from '@repo/backend/internal-http';
import { MODULE_ERROR_HTTP_STATUS } from './payments.errors';

export type AppDeps = { env: Env; logger: Logger; endpoints: Endpoint[] };
export function createApp({ env, logger, endpoints }: AppDeps) {
  const app = express();

  app.set('trust proxy', env.TRUST_PROXY);
  app.use(createHttpLogger(logger));
  app.use(helmet());
  app.use(express.json({ limit: '100kb' }));

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: SERVICE_NAME });
  });

  app.use(INTERNAL_PREFIX, createRateLimit({ limit: env.RATE_LIMIT_PER_MINUTE }));

  mountEndpoints(app, endpoints, {
    audience: SERVICE_NAME,
    trustedKeys: { api: importServicePublicKey(env.API_SERVICE_PUBLIC_KEY) },
  });

  app.use(notFoundHandler);
  app.use(createErrorHandler(MODULE_ERROR_HTTP_STATUS));

  return app;
}
