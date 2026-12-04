import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import { idParamsSchema } from '@/common/requests';
import { errorResponses } from '@/openapi/registry';
import { listUsersQuerySchema, userPageSchema, userResponseSchema } from './users.schemas';

const bearerAuth = [{ bearerAuth: [] }];

export function registerUsersOpenApi(registry: OpenAPIRegistry) {
  registry.registerPath({
    method: 'get',
    path: '/users',
    operationId: 'listUsers',
    tags: ['Users'],
    summary: 'List users (admin)',
    security: bearerAuth,
    request: { query: listUsersQuerySchema },
    responses: {
      200: { description: 'OK', content: { 'application/json': { schema: userPageSchema } } },
      400: errorResponses[400],
      401: errorResponses[401],
      403: errorResponses[403],
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/users/{id}',
    operationId: 'getUser',
    tags: ['Users'],
    summary: 'Get a user (admin)',
    security: bearerAuth,
    request: { params: idParamsSchema },
    responses: {
      200: { description: 'OK', content: { 'application/json': { schema: userResponseSchema } } },
      400: errorResponses[400],
      401: errorResponses[401],
      403: errorResponses[403],
      404: errorResponses[404],
    },
  });
}
