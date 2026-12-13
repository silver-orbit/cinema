import { defineRoutes, route } from '@/common/http';
import { idParamsSchema } from '@/common/requests';
import type { AdminUsersController } from './admin-users.controller';
import {
  listUsersQuerySchema,
  userAdminPageResponseSchema,
  userAdminResponseSchema,
} from './users.dto';

export function adminUsersRoutes(users: AdminUsersController) {
  return defineRoutes('/users', 'Users', [
    route({
      method: 'get',
      path: '/',
      operationId: 'listUsers',
      summary: 'List users (admin)',
      description:
        'Customers and employees. `q` matches part of the email or full name, ignoring case.',
      access: 'users:read',
      request: { query: listUsersQuerySchema },
      response: userAdminPageResponseSchema,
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
      response: userAdminResponseSchema,
      errors: [404],
      handler: ({ params }) => users.get(params.id),
    }),
  ]);
}
