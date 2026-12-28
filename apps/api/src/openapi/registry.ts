import { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import type { DocumentedErrorStatus } from '@/common/http';
import { errorResponseSchema } from '@/common/responses';
import { REFRESH_COOKIE } from '@/modules/auth';

export const SECURITY_SCHEME = {
  CALLBACK: 'paymentCallback',
  BEARER: 'bearerAuth',
  REFRESH_COOKIE: 'refreshCookie',
} as const;

export function createRegistry() {
  const registry = new OpenAPIRegistry();
  registry.register('ErrorResponse', errorResponseSchema);
  registry.registerComponent('securitySchemes', SECURITY_SCHEME.BEARER, {
    type: 'http',
    scheme: 'bearer',
    bearerFormat: 'JWT',
  });
  registry.registerComponent('securitySchemes', SECURITY_SCHEME.REFRESH_COOKIE, {
    type: 'apiKey',
    in: 'cookie',
    name: REFRESH_COOKIE,
  });
  registry.registerComponent('securitySchemes', SECURITY_SCHEME.CALLBACK, {
    type: 'apiKey',
    in: 'header',
    name: 'x-api-key',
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
  502: { description: 'Bad gateway', content: errorContent },
  503: { description: 'Service unavailable', content: errorContent },
  504: { description: 'Gateway timeout', content: errorContent },
} satisfies Record<DocumentedErrorStatus, unknown>;
