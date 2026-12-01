import { ErrorResponse } from '@repo/contracts';
import express from 'express';
import helmet from 'helmet';
import type { Logger } from 'pino';
import {
  createErrorHandler,
  createHttpLogger,
  createRateLimit,
  notFoundHandler,
} from '@repo/backend';
import { SERVICE_NAME, type Env } from './config';

export type AppDeps = { env: Env; logger: Logger };

// Called only by other services, so there is no CORS. Routes are added under /api/v1.
export function createApp({ env, logger }: AppDeps) {
  const app = express();

  app.set('trust proxy', env.TRUST_PROXY);
  app.use(createHttpLogger(logger));
  app.use(helmet());
  app.use(express.json({ limit: '100kb' }));

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: SERVICE_NAME, revision: env.GIT_SHA });
  });

  app.use('/api/v1', createRateLimit(env.RATE_LIMIT_PER_MINUTE));

  app.use(notFoundHandler);
  app.use(createErrorHandler(ErrorResponse));

  return app;
}
