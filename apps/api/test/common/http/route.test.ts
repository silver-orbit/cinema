import { describe, expect, expectTypeOf, it } from 'vitest';
import { route } from '@/common/http';
import { z } from '@/openapi';

describe('route', () => {
  const base = {
    method: 'post',
    path: '/',
    operationId: 'updateItem',
    summary: 'Update an item',
    access: 'users:read',
  } as const;

  it('exposes the resolved access policy and hides the handler', () => {
    const item = route({ ...base, status: 204, handler: async () => {} });

    expect(item.access).toEqual({ mode: 'authenticated', permission: 'users:read' });
    expect(item).not.toHaveProperty('handler');
  });

  it('types each parsed request part as its schema output', () => {
    const schemas = {
      body: z.object({ name: z.string().default('Item') }),
      query: z.object({ page: z.coerce.number().default(1) }),
      params: z.object({ id: z.coerce.number() }),
      cookies: z.object({ visits: z.coerce.number().default(0) }),
    };

    route({
      ...base,
      path: '/:id',
      request: schemas,
      status: 204,
      handler: async ({ body, query, params, cookies }) => {
        expectTypeOf(body).toEqualTypeOf<z.output<typeof schemas.body>>();
        expectTypeOf(query).toEqualTypeOf<z.output<typeof schemas.query>>();
        expectTypeOf(params).toEqualTypeOf<z.output<typeof schemas.params>>();
        expectTypeOf(cookies).toEqualTypeOf<z.output<typeof schemas.cookies>>();
      },
    });
  });

  it('types request parts without schemas as undefined', () => {
    route({
      ...base,
      status: 204,
      handler: async ({ body, query, params, cookies }) => {
        expectTypeOf(body).toEqualTypeOf<undefined>();
        expectTypeOf(query).toEqualTypeOf<undefined>();
        expectTypeOf(params).toEqualTypeOf<undefined>();
        expectTypeOf(cookies).toEqualTypeOf<undefined>();
      },
    });
  });

  it('requires the response schema output as the handler result', () => {
    const response = z.string().transform((value) => value.length);
    type Config = Parameters<typeof route<'users:read', Record<never, never>, typeof response>>[0];

    expectTypeOf<Config['handler']>().returns.toEqualTypeOf<Promise<z.output<typeof response>>>();

    route({
      ...base,
      response,
      // @ts-expect-error The handler must return the transformed number.
      handler: async () => 'Item',
    });
  });

  it('requires a void handler result for a 204 without a response schema', () => {
    type Config = Parameters<typeof route<'users:read'>>[0];

    expectTypeOf<Config['handler']>().returns.toEqualTypeOf<Promise<void>>();
    route({ ...base, status: 204, handler: async () => {} });
  });
});
