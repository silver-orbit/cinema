import { describe, expect, it } from 'vitest';
import { checkRouteGroups, defineRoutes, route } from '@/common/http';
import { z } from '@/openapi';

describe('defineRoutes', () => {
  const base = {
    method: 'get',
    path: '/',
    operationId: 'x',
    summary: 'x',
    access: 'public',
    response: z.object({}),
    handler: async () => ({}),
  } as const;

  it('refuses the same route twice, whatever the param names', () => {
    const byId = route({
      ...base,
      path: '/:id',
      operationId: 'byId',
      request: { params: z.object({ id: z.string() }) },
    });
    const byUserId = route({
      ...base,
      path: '/:userId',
      operationId: 'byUserId',
      request: { params: z.object({ userId: z.string() }) },
    });

    expect(() => checkRouteGroups([defineRoutes('/a', 'A', [byId, byUserId])])).toThrow(
      /declared twice/,
    );
  });

  it('refuses paths Express and OpenAPI would read differently', () => {
    for (const path of ['/fixed/', '/Fixed', '/a{/:b}', '/*rest']) {
      expect(() => defineRoutes('/a', 'A', [route({ ...base, path })])).toThrow(/path syntax/);
    }
  });

  it('refuses a 204 with a body schema and a 200 without one', () => {
    expect(() => defineRoutes('/a', 'A', [route({ ...base, status: 204 })])).toThrow(/204/);
    expect(() =>
      defineRoutes('/a', 'A', [route({ ...base, response: undefined, handler: async () => {} })]),
    ).toThrow(/204/);
  });

  it('refuses path params that the schema does not declare', () => {
    expect(() => defineRoutes('/a', 'A', [route({ ...base, path: '/:id' })])).toThrow(/params/);
  });

  it('refuses an operationId used twice across groups', () => {
    const a = defineRoutes('/a', 'A', [route(base)]);
    const b = defineRoutes('/b', 'B', [route(base)]);
    expect(() => checkRouteGroups([a, b])).toThrow(/used twice/);
  });
});
