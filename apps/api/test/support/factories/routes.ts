import { expectTypeOf } from 'vitest';
import type { AuthContext } from '@/common/auth';
import { defineRoutes, route } from '@/common/http';
import { z } from '@/openapi';

export const received: unknown[] = [];

export const items = defineRoutes('/items', 'Items', [
  route({
    method: 'get',
    path: '/visits',
    operationId: 'getVisits',
    summary: 'Read the visitor counter',
    access: 'public',
    request: { cookies: z.object({ visits: z.coerce.number().default(0) }) },
    response: z.object({ visits: z.number() }),
    handler: async ({ cookies }) => cookies,
  }),
  route({
    method: 'get',
    path: '/me',
    operationId: 'whoAmI',
    summary: 'Who am I',
    access: 'authenticated',
    response: z.object({ userId: z.string() }),
    handler: async ({ auth }) => {
      expectTypeOf(auth).toEqualTypeOf<AuthContext>();
      return { userId: auth.userId };
    },
  }),
  route({
    method: 'get',
    path: '/visitor',
    operationId: 'whoIsVisiting',
    summary: 'Guest or signed-in user',
    access: 'optional',
    response: z.object({ userId: z.string().nullable() }),
    handler: async ({ auth }) => {
      expectTypeOf(auth).toEqualTypeOf<AuthContext | undefined>();
      return { userId: auth?.userId ?? null };
    },
  }),
  route({
    method: 'get',
    path: '/:id',
    operationId: 'getItem',
    summary: 'Get an item',
    access: 'users:read',
    request: {
      params: z.object({ id: z.uuid() }),
      query: z.object({ page: z.coerce.number().default(1) }),
    },
    response: z.object({ id: z.uuid(), page: z.number() }),
    errors: [404],
    handler: async ({ auth, params, query }) => {
      expectTypeOf(auth).toEqualTypeOf<AuthContext>();
      return { id: params.id, page: query.page };
    },
  }),
  route({
    method: 'post',
    path: '/',
    operationId: 'createItem',
    summary: 'Create an item',
    access: 'public',
    request: { body: z.object({ name: z.string().min(1) }) },
    status: 204,
    handler: async ({ body, auth }) => {
      expectTypeOf(auth).toEqualTypeOf<undefined>();
      received.push({ body, auth });
    },
  }),
]);
