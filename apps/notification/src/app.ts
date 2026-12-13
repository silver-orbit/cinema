import express from 'express';
import helmet from 'helmet';
import type { Logger } from 'pino';
import {
  createErrorHandler,
  createHttpLogger,
  createRateLimit,
  importServicePublicKey,
  notFoundHandler,
  requireServiceToken,
} from '@repo/backend';
import { SERVICE_NAME, type Env } from './config';
import { sendEmailHandler, type EmailsController } from './modules/emails';

export type AppDeps = { env: Env; logger: Logger; emails: EmailsController };

// Called only by other services, so there is no CORS. Routes are added under /api/v1.
export function createApp({ env, logger, emails }: AppDeps) {
  const app = express();

  app.set('trust proxy', env.TRUST_PROXY);
  app.use(createHttpLogger(logger));
  app.use(helmet());
  app.use(express.json({ limit: '100kb' }));

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: SERVICE_NAME });
  });

  app.use('/api/v1', createRateLimit({ limit: env.RATE_LIMIT_PER_MINUTE }));

  app.post(
    '/api/v1/emails',
    requireServiceToken({
      audience: SERVICE_NAME,
      scope: 'emails:send',
      trustedKeys: { api: importServicePublicKey(env.API_SERVICE_PUBLIC_KEY) },
    }),
    sendEmailHandler(emails),
  );

  app.use(notFoundHandler);
  app.use(createErrorHandler());

  return app;
}
