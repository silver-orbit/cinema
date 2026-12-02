import { OpenApiGeneratorV31 } from '@asteasolutions/zod-to-openapi';
import { registerModulesOpenApi } from '@/modules/openapi';
import { createRegistry } from './registry';

export function buildOpenApiDocument() {
  const registry = createRegistry();
  registerModulesOpenApi(registry);

  return new OpenApiGeneratorV31(registry.definitions).generateDocument({
    openapi: '3.1.0',
    info: {
      title: 'Cinema API',
      version: '0.1.0',
      description: 'Core service: accounts, movies, cinemas, showtimes, bookings and reports.',
      license: { name: 'UNLICENSED', identifier: 'UNLICENSED' },
    },
    servers: [{ url: '/api/v1' }],
  });
}
