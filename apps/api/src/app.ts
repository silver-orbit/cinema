import { movieShareRoutes } from '@/modules/movies';
import { verifyCallback } from '@/modules/orders';
import type { createAppModule } from '@/app.module';
import { MODULE_ERROR_HTTP_STATUS } from '@/common/errors';
import { mountRoutes } from '@/common/http';
import { API_PREFIX, SERVICE_NAME, type ConfigService } from '@/config';
import { buildOpenApiDocument } from '@/openapi';
import {
  createErrorHandler,
  createHttpLogger,
  createRateLimit,
  notFoundHandler,
} from '@repo/backend';
import { REQUEST_ID_HEADER } from '@repo/contracts';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import type { Logger } from 'pino';
import swaggerUi from 'swagger-ui-express';

export function createApp(
  config: ConfigService,
  logger: Logger,
  {
    routeGroups,
    catalogMovies,
    authenticate,
    checkAccess,
    rateLimitStore,
  }: ReturnType<typeof createAppModule>,
) {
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
  app.post(
    API_PREFIX + '/internal/payment-events',
    express.raw({ type: 'application/json', limit: '8kb', inflate: false }),
    verifyCallback(config.callback),
  );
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

  app.use(
    '/share/movies',
    movieShareRoutes(catalogMovies, {
      webUrl: config.app.webUrl,
      rateLimitPerMinute: config.app.rateLimitPerMinute,
      rateLimitStore,
    }),
  );

  app.use(notFoundHandler);
  app.use(createErrorHandler(MODULE_ERROR_HTTP_STATUS));

  return app;
}
