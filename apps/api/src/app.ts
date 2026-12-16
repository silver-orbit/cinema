import compression from 'compression';
import cookieParser from 'cookie-parser';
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
  type RateLimitStore,
} from '@repo/backend';
import type { Db } from '@repo/backend/database';
import type { RedisClient } from '@repo/backend/redis';
import { REQUEST_ID_HEADER } from '@repo/contracts';
import { createAppModule } from '@/app.module';
import { MODULE_ERROR_HTTP_STATUS } from '@/common/errors';
import { mountRoutes } from '@/common/http';
import { API_PREFIX, SERVICE_NAME, type ConfigService } from '@/config';
import { buildOpenApiDocument } from '@/openapi';

export type AppDeps = {
  config: ConfigService;
  db: Db;
  redis: RedisClient;
  logger: Logger;
  rateLimitStore?: RateLimitStore;
};

export function createApp({ config, db, redis, logger, rateLimitStore }: AppDeps) {
  const { routeGroups, authenticate, checkAccess } = createAppModule(
    config,
    db,
    redis,
    logger,
    rateLimitStore,
  );
  const openApiDocument = buildOpenApiDocument(routeGroups);

  const app = express();
  app.set('trust proxy', config.app.trustProxy);
  app.use(createHttpLogger(logger));
  app.use(helmet());
  app.use(
    cors({
      origin: config.app.corsOrigins,
      credentials: true,
      exposedHeaders: [REQUEST_ID_HEADER, 'Retry-After'],
    }),
  );
  // Counted before the body is decompressed and parsed, so rejected bodies use up the budget too.
  app.use(API_PREFIX, createRateLimit({ limit: config.app.rateLimitPerMinute }));
  app.use(compression());
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: SERVICE_NAME });
  });

  app.get('/docs/openapi.json', (_req, res) => {
    res.json(openApiDocument);
  });
  app.use('/docs', swaggerUi.serve, swaggerUi.setup(openApiDocument));

  for (const group of routeGroups) {
    app.use(`${API_PREFIX}${group.prefix}`, mountRoutes(group, authenticate, checkAccess));
  }

  app.use(notFoundHandler);
  app.use(createErrorHandler(MODULE_ERROR_HTTP_STATUS));

  return app;
}
