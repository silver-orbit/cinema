import { defineRoutes, route } from '@/common/http';
import { idParamsSchema } from '@/common/requests';
import type { MeSessionsController } from './me-sessions.controller';
import { sessionsResponseSchema } from './me-sessions.dto';

export function meSessionsRoutes(sessions: MeSessionsController) {
  return defineRoutes('/me/sessions', 'Me', [
    route({
      method: 'get',
      path: '/',
      operationId: 'listMySessions',
      summary: 'List my active sessions',
      description:
        'Returns active signed-in devices of the caller, ordered from most recently used to oldest.',
      access: 'authenticated',
      response: sessionsResponseSchema,
      handler: ({ auth }) => sessions.list(auth),
    }),

    route({
      method: 'delete',
      path: '/:id',
      operationId: 'revokeMySession',
      summary: 'Sign out of another device',
      description:
        'Revokes one active session belonging to the caller. ' +
        'Returns 404 AUTH.SESSION_NOT_FOUND when the session does not exist, belongs to another ' +
        'account or is no longer active, and 422 AUTH.CANNOT_REVOKE_CURRENT_SESSION for the ' +
        'current session (use POST /auth/logout instead).',
      access: 'authenticated',
      request: { params: idParamsSchema },
      status: 204,
      errors: [404, 422],
      handler: ({ auth, params }) => sessions.revoke(auth, params.id),
    }),
  ]);
}
