import { defineRoutes, route } from '@/common/http';
import { idParamsSchema } from '@/common/requests';
import type { UsersController } from './users.controller';
import { listUsersQuerySchema, userPageResponseSchema, userResponseSchema } from './users.dto';

export function usersRoutes(users: UsersController) {
  return defineRoutes('/users', 'Users', [
    route({
      method: 'get',
      path: '/',
      operationId: 'listUsers',
      summary: 'List users (admin)',
      access: 'users:read',
      request: { query: listUsersQuerySchema },
      response: userPageResponseSchema,
      handler: ({ query }) => users.list(query),
    }),

    route({
      method: 'get',
      path: '/:id',
      operationId: 'getUser',
      summary: 'Get a user (admin)',
      description: 'Returns USER.NOT_FOUND when the user does not exist.',
      access: 'users:read',
      request: { params: idParamsSchema },
      response: userResponseSchema,
      errors: [404],
      handler: ({ params }) => users.get(params.id),
    }),
  ]);
}
