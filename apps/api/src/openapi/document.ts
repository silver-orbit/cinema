import { OpenApiGeneratorV31 } from '@asteasolutions/zod-to-openapi';
import type { RouteGroup } from '@/common/http';
import { API_PREFIX } from '@/config';
import { registerRoutes } from './register-routes';
import { createRegistry } from './registry';

export function buildOpenApiDocument(groups: RouteGroup[]) {
  const registry = createRegistry();
  for (const group of groups) registerRoutes(registry, group);

  return new OpenApiGeneratorV31(registry.definitions).generateDocument({
    openapi: '3.1.0',
    info: {
      title: 'Cinema API',
      version: '0.1.0',
      description: 'Core service: accounts, movies, cinemas, showtimes, bookings and reports.',
      license: { name: 'UNLICENSED', identifier: 'UNLICENSED' },
    },
    servers: [{ url: API_PREFIX }],
  });
}
