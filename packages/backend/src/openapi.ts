import {
  extendZodWithOpenApi,
  OpenAPIRegistry,
  OpenApiGeneratorV31,
} from '@asteasolutions/zod-to-openapi';
import { errorResponseSchema } from '@repo/contracts';
import { STATUS_CODES } from 'node:http';
import { z } from 'zod';
import { API_PREFIX, type InternalRoute } from './internal-http';
import type { ServiceName } from './service-name';

extendZodWithOpenApi(z);

export function serviceDocument(service: ServiceName, routes: InternalRoute[]) {
  const registry = new OpenAPIRegistry();
  registry.registerComponent('securitySchemes', 'serviceToken', {
    type: 'http',
    scheme: 'bearer',
    bearerFormat: 'JWT',
    description: 'Ed25519 JWT issued by api for ' + service,
  });
  const error = registry.register('ErrorResponse', z.object(errorResponseSchema.shape));
  const json = (schema: z.ZodType) => ({ 'application/json': { schema } });
  for (const route of routes) {
    const codes = new Set([
      400,
      429,
      500,
      ...(route.body ? [413] : []),
      ...(route.scope ? [401] : []),
      ...route.errors,
    ]);
    const errors = Object.fromEntries(
      [...codes].map((code) => [
        code,
        {
          description: STATUS_CODES[code] ?? 'Error',
          content: json(error),
          headers: z.object({
            'x-request-id': z.string(),
            ...(code === 401 ? { 'WWW-Authenticate': z.literal('Bearer') } : {}),
            ...([429, 503].includes(code) ? { 'Retry-After': z.string().optional() } : {}),
          }),
        },
      ]),
    );
    registry.registerPath({
      method: route.method,
      path: route.path.replace(/:(\w+)/g, '{$1}'),
      operationId: route.operationId,
      summary: route.summary,
      description: [
        route.developmentOnly ? 'Development only. Available with the mock provider.' : '',
        route.scope ? 'Requires aud=' + service + ' and scope=' + route.scope + '.' : '',
      ]
        .filter(Boolean)
        .join(' '),
      security: route.scope ? [{ serviceToken: [] }] : [],
      request: {
        params: route.params,
        query: route.query,
        headers: z.object({ 'x-request-id': z.string().optional() }),
        body: route.body ? { required: true, content: json(route.body) } : undefined,
      },
      responses: {
        ...errors,
        [route.status]: {
          description: route.status === 202 ? 'Accepted' : 'OK',
          headers: z.object({ 'x-request-id': z.string() }),
          content: { [route.contentType ?? 'application/json']: { schema: route.response } },
        },
      },
    });
  }
  return new OpenApiGeneratorV31(registry.definitions).generateDocument({
    openapi: '3.1.0',
    info: {
      title: 'Cinema ' + service,
      version: '0.1.0',
      license: { name: 'UNLICENSED', identifier: 'UNLICENSED' },
    },
    servers: [{ url: API_PREFIX }],
  });
}
