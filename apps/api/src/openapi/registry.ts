import { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import { errorResponseSchema } from '@/common/responses/error.response';

/** A new registry with the shared components. Each document build starts from its own registry. */
export function createRegistry() {
  const registry = new OpenAPIRegistry();
  registry.register('ErrorResponse', errorResponseSchema);
  registry.registerComponent('securitySchemes', 'bearerAuth', {
    type: 'http',
    scheme: 'bearer',
    bearerFormat: 'JWT',
  });
  return registry;
}

/** Use on endpoints anyone can call. Protected endpoints use `[{ bearerAuth: [] }]`. */
export const publicAccess: Record<string, string[]>[] = [];

const errorContent = { 'application/json': { schema: errorResponseSchema } };

export const errorResponses = {
  400: { description: 'Validation failed', content: errorContent },
  401: { description: 'Unauthorized', content: errorContent },
  403: { description: 'Forbidden', content: errorContent },
  404: { description: 'Not found', content: errorContent },
  413: { description: 'Payload too large', content: errorContent },
  429: { description: 'Too many requests', content: errorContent },
  500: { description: 'Internal server error', content: errorContent },
};
