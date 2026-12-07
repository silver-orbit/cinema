import { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import type { DocumentedErrorStatus } from '@/common/http';
import { errorResponseSchema } from '@/common/responses';

export const SECURITY_SCHEME = {
  BEARER: 'bearerAuth',
} as const;

export function createRegistry() {
  const registry = new OpenAPIRegistry();
  registry.register('ErrorResponse', errorResponseSchema);
  registry.registerComponent('securitySchemes', SECURITY_SCHEME.BEARER, {
    type: 'http',
    scheme: 'bearer',
    bearerFormat: 'JWT',
  });
  return registry;
}

const errorContent = { 'application/json': { schema: errorResponseSchema } };

export const errorResponses = {
  400: { description: 'Validation failed', content: errorContent },
  401: { description: 'Unauthorized', content: errorContent },
  403: { description: 'Forbidden', content: errorContent },
  404: { description: 'Not found', content: errorContent },
  409: { description: 'Conflict', content: errorContent },
  413: { description: 'Payload too large', content: errorContent },
  422: { description: 'Unprocessable entity', content: errorContent },
  429: { description: 'Too many requests', content: errorContent },
  500: { description: 'Internal server error', content: errorContent },
  503: { description: 'Service unavailable', content: errorContent },
} satisfies Record<DocumentedErrorStatus, unknown>;
