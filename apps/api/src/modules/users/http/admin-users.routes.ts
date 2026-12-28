import { defineRoutes, route } from '@/common/http';
import { idParamsSchema } from '@/common/requests';
import type { AdminUsersController } from './admin-users.controller';
import {
  banUserBodySchema,
  changeUserRoleBodySchema,
  changeUserCinemaBodySchema,
  createUserBodySchema,
  resetUserPasswordBodySchema,
  listUsersQuerySchema,
  updateUserBodySchema,
  userAdminPageResponseSchema,
  userAdminResponseSchema,
} from './users.dto';

export function adminUsersRoutes(users: AdminUsersController) {
  return defineRoutes('/admin/users', 'Users', [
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
      method: 'post',
      path: '/',
      operationId: 'createUser',
      summary: 'Create an employee account (admin)',
      description:
        'For staff, managers and admins; customers register themselves. The email counts as ' +
        'verified and no mail is sent. Requires cinemaId for staff and managers only. Returns 404 USER.CINEMA_NOT_FOUND, 422 USER.INVALID_CINEMA or 409 USER.EMAIL_TAKEN.',
      access: 'users:create',
      request: { body: createUserBodySchema },
      response: userAdminResponseSchema,
      status: 201,
      errors: [404, 409, 422],
      handler: ({ body, auth, req }) => users.create(body, auth, req),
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

    route({
      method: 'patch',
      path: '/:id',
      operationId: 'updateUser',
      summary: 'Update a user (admin)',
      description:
        'Only the fields sent are changed, and a new email counts as verified. Returns 404 ' +
        'USER.NOT_FOUND or 409 USER.EMAIL_TAKEN.',
      access: 'users:update',
      request: { params: idParamsSchema, body: updateUserBodySchema },
      response: userAdminResponseSchema,
      errors: [404, 409],
      handler: ({ params, body, auth, req }) => users.update(params.id, body, auth, req),
    }),

    route({
      method: 'put',
      path: '/:id/cinema',
      operationId: 'changeUserCinema',
      summary: 'Assign a staff member or manager to a cinema (admin)',
      description:
        'Reassigning revokes all sessions. Repeating the current assignment is safe. Returns 404 USER.NOT_FOUND or USER.CINEMA_NOT_FOUND, or 422 USER.INVALID_CINEMA.',
      access: 'users:update-cinema',
      request: { params: idParamsSchema, body: changeUserCinemaBodySchema },
      response: userAdminResponseSchema,
      errors: [404, 422],
      handler: ({ params, body, auth, req }) => users.changeCinema(params.id, body, auth, req),
    }),

    route({
      method: 'patch',
      path: '/:id/role',
      operationId: 'changeUserRole',
      summary: "Change a user's role (admin)",
      description:
        'Updates role and cinema together and revokes sessions. Returns 404 USER.NOT_FOUND or USER.CINEMA_NOT_FOUND, 422 USER.INVALID_CINEMA, USER.CANNOT_CHANGE_OWN_ROLE ' +
        'or USER.LAST_ADMIN.',
      access: 'users:update-role',
      request: { params: idParamsSchema, body: changeUserRoleBodySchema },
      response: userAdminResponseSchema,
      errors: [404, 422],
      handler: ({ params, body, auth, req }) => users.changeRole(params.id, body, auth, req),
    }),

    route({
      method: 'post',
      path: '/:id/ban',
      operationId: 'banUser',
      summary: 'Ban a user (admin)',
      description:
        'Signs the user out of every device and blocks signing in. Permission routes reject revoked sessions. Returns 404 USER.NOT_FOUND, 409 USER.ALREADY_BANNED, ' +
        'or 422 USER.CANNOT_BAN_SELF or USER.LAST_ADMIN.',
      access: 'users:ban',
      request: { params: idParamsSchema, body: banUserBodySchema },
      response: userAdminResponseSchema,
      errors: [404, 409, 422],
      handler: ({ params, body, auth, req }) => users.ban(params.id, body, auth, req),
    }),

    route({
      method: 'post',
      path: '/:id/unban',
      operationId: 'unbanUser',
      summary: 'Unban a user (admin)',
      description: 'Returns 404 USER.NOT_FOUND or 409 USER.ALREADY_ACTIVE.',
      access: 'users:ban',
      request: { params: idParamsSchema },
      response: userAdminResponseSchema,
      errors: [404, 409],
      handler: ({ params, auth, req }) => users.unban(params.id, auth, req),
    }),

    route({
      method: 'post',
      path: '/:id/password',
      operationId: 'resetUserPassword',
      summary: 'Reset an employee password (admin)',
      description:
        'Resets the password and revokes all sessions for staff, managers or admins. ' +
        'Returns 403 FORBIDDEN for a customer or 404 USER.NOT_FOUND.',
      access: 'users:update',
      request: { params: idParamsSchema, body: resetUserPasswordBodySchema },
      status: 204,
      errors: [404],
      handler: ({ params, body, auth, req }) => users.resetPassword(params.id, body, auth, req),
    }),
  ]);
}
