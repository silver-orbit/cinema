import { defineRoutes, route } from '@/common/http';
import type { MeController } from './me.controller';
import { meResponseSchema, updateMeBodySchema } from './me.dto';

export function meRoutes(me: MeController) {
  return defineRoutes('/me', 'Me', [
    route({
      method: 'get',
      path: '/',
      operationId: 'getMe',
      summary: 'Get my profile',
      description: 'The web calls this after a refresh to learn who is signed in.',
      access: 'profile:read',
      response: meResponseSchema,
      handler: ({ auth }) => me.get(auth.userId),
    }),

    route({
      method: 'patch',
      path: '/',
      operationId: 'updateMe',
      summary: 'Update my profile',
      description:
        'Updates only the fields sent. Email and role cannot be changed here; unknown fields are ignored.',
      access: 'profile:update',
      request: { body: updateMeBodySchema },
      response: meResponseSchema,
      handler: ({ auth, body }) => me.update(auth.userId, body),
    }),
  ]);
}
