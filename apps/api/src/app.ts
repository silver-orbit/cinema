import compression from 'compression';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import type { Logger } from 'pino';
import swaggerUi from 'swagger-ui-express';
import {
  createErrorHandler,
  createHttpLogger,
  createRateLimit,
  notFoundHandler,
} from '@repo/backend';
import { MODULE_ERROR_HTTP_STATUS } from './common/errors/http-status';
import { SERVICE_NAME, type Env } from './config';
import type { Db } from '@repo/backend/database';
import type { RedisClient } from '@repo/backend/redis';
import { createApiRouter } from './modules';
import { buildOpenApiDocument } from './openapi';

export type AppDeps = {
  env: Env;
  db: Db;
  logger: Logger;
  redis?: Pick<RedisClient, 'sendCommand'>;
};

export function createApp({ env, db, logger, redis }: AppDeps) {
  const app = express();
  const openApiDocument = buildOpenApiDocument();

  app.locals.redis = redis;
  app.set('trust proxy', env.TRUST_PROXY);
  app.use(createHttpLogger(logger));
  app.use(helmet());
  app.use(cors({ origin: env.CORS_ORIGINS, credentials: true }));
  app.use(compression());
  app.use(express.json({ limit: '100kb' }));

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: SERVICE_NAME });
  });

  app.get('/docs/openapi.json', (_req, res) => {
    res.json(openApiDocument);
  });
  app.use('/docs', swaggerUi.serve, swaggerUi.setup(openApiDocument));

  app.use('/api/v1', createRateLimit({ limit: env.RATE_LIMIT_PER_MINUTE }), createApiRouter(db));

  app.use(notFoundHandler);
  app.use(createErrorHandler(MODULE_ERROR_HTTP_STATUS));

  return app;
}
