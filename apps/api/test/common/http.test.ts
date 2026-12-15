import { createErrorHandler, createHttpLogger, createLogger } from '@repo/backend';
import cookieParser from 'cookie-parser';
import express from 'express';
import request from 'supertest';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { AccessTokenService, createAuthenticate, type AuthContext } from '@/common/auth';
import { checkRouteGroups, defineRoutes, mountRoutes, route } from '@/common/http';
import { resolveAccess } from '@/common/http/route-access';
import { createRegistry, z } from '@/openapi';
import { registerRoutes, toOpenApiPath } from '@/openapi/register-routes';
import { bearer, TEST_USER_ID, testConfig, testEnv } from '../helpers';

const received: unknown[] = [];

const items = defineRoutes('/items', 'Items', [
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

const app = express();
app.use(createHttpLogger(createLogger(testEnv(), 'test')));
app.use(express.json());
app.use(cookieParser());
app.use(
  '/items',
  mountRoutes(
    items,
    createAuthenticate(new AccessTokenService(testConfig().auth.jwt)),
    (_req, _res, next) => next(),
  ),
);
app.use(createErrorHandler());

const ID = '00000000-0000-4000-8000-000000000001';

describe('resolveAccess', () => {
  it.each(['public', 'optional', 'authenticated'] as const)('resolves the %s mode', (mode) => {
    expect(resolveAccess(mode)).toEqual({ mode });
  });

  it('requires authentication for a permission', () => {
    expect(resolveAccess('users:read')).toEqual({
      mode: 'authenticated',
      permission: 'users:read',
    });
  });
});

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

describe('mountRoutes', () => {
  it('passes parsed cookies to the handler', async () => {
    const res = await request(app).get('/items/visits').set('cookie', 'visits=3');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ visits: 3 });
  });

  it('passes parsed params and query to the handler', async () => {
    const res = await request(app)
      .get(`/items/${ID}?page=3`)
      .set('authorization', await bearer('admin'));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id: ID, page: 3 });
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('checks the token, then the permission, then the input', async () => {
    const anonymous = await request(app).get(`/items/${ID}`);
    expect(anonymous.status).toBe(401);
    expect(anonymous.headers['www-authenticate']).toBe('Bearer');
    expect(anonymous.headers['cache-control']).toBe('no-store');

    const customer = await request(app)
      .get(`/items/${ID}`)
      .set('authorization', await bearer('customer'));
    expect(customer.status).toBe(403);
    expect(customer.headers['cache-control']).toBe('no-store');

    const invalid = await request(app)
      .get('/items/nope')
      .set('authorization', await bearer('admin'));
    expect(invalid.status).toBe(400);
    expect(invalid.body.code).toBe('VALIDATION');
  });

  it('accepts the Bearer scheme in any case', async () => {
    const token = (await bearer('customer')).split(' ')[1];
    const res = await request(app).get('/items/me').set('authorization', `bEaReR  ${token}`);

    expect(res.body).toEqual({ userId: TEST_USER_ID });
  });

  it('answers 204 without a body, with no caller on public routes', async () => {
    received.length = 0;
    const ok = await request(app)
      .post('/items')
      .set('authorization', await bearer('admin'))
      .send({ name: 'x' });
    const bad = await request(app).post('/items').send({ name: '' });

    expect(ok.status).toBe(204);
    expect(ok.text).toBe('');
    expect(received).toEqual([{ body: { name: 'x' }, auth: undefined }]);
    expect(bad.status).toBe(400);
  });
});

describe('optional access', () => {
  it('lets guests in, knows signed-in users and refuses a bad token', async () => {
    const guest = await request(app).get('/items/visitor');
    const user = await request(app)
      .get('/items/visitor')
      .set('authorization', await bearer('customer'));
    const bad = await request(app).get('/items/visitor').set('authorization', 'Bearer a.b.c');

    expect(guest.body).toEqual({ userId: null });
    expect(user.body).toEqual({ userId: TEST_USER_ID });
    expect(bad.status).toBe(401);
    expect((await request(app).get('/items/visitor').set('authorization', '')).status).toBe(401);
  });
});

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

describe('registerRoutes', () => {
  const registry = createRegistry();
  registerRoutes(registry, items);
  const paths = registry.definitions.flatMap((d) => (d.type === 'route' ? [d.route] : []));
  const byId = (id: string) => paths.find((r) => r.operationId === id)!;

  it('turns Express paths into OpenAPI paths', () => {
    expect(toOpenApiPath('/users', '/')).toBe('/users');
    expect(toOpenApiPath('/users', '/:id/roles/:roleId')).toBe('/users/{id}/roles/{roleId}');
    expect(byId('getItem').path).toBe('/items/{id}');
  });

  it('derives security and error responses from the route', () => {
    expect(Object.keys(byId('getItem').responses)).toEqual([
      '200',
      '400',
      '401',
      '403',
      '404',
      '429',
      '500',
    ]);
    expect(byId('getItem').security).toEqual([{ bearerAuth: [] }]);
    expect(Object.keys(byId('createItem').responses)).toEqual(['204', '400', '413', '429', '500']);
    expect(byId('createItem').security).toEqual([]);
    expect(Object.keys(byId('whoAmI').responses)).toEqual(['200', '401', '429', '500']);
    expect(byId('whoIsVisiting').security).toEqual([{}, { bearerAuth: [] }]);
    expect(Object.keys(byId('whoIsVisiting').responses)).toEqual(['200', '401', '429', '500']);
  });

  it('documents an ordinary cookie without changing route security', () => {
    const visits = byId('getVisits');
    expect(visits.security).toEqual([]);
    expect(visits.request?.cookies?.safeParse({ visits: '3' })).toMatchObject({
      success: true,
      data: { visits: 3 },
    });
  });

  it('documents the headers of the success response', () => {
    const download = defineRoutes('/download', 'Download', [
      route({
        method: 'post',
        path: '/',
        operationId: 'download',
        summary: 'Download an item',
        access: 'public',
        status: 204,
        responseHeaders: z.object({ 'Content-Disposition': z.string() }),
        handler: async () => {},
      }),
    ]);
    const own = createRegistry();
    registerRoutes(own, download);
    const [downloadRoute] = own.definitions.flatMap((d) => (d.type === 'route' ? [d.route] : []));

    expect(downloadRoute.responses['204']).toHaveProperty('headers', expect.anything());
    expect(byId('getItem').responses['200']).not.toHaveProperty('headers', expect.anything());
  });

  it('supports bodyless 202 Accepted routes in Express and OpenAPI', async () => {
    const jobs = defineRoutes('/jobs', 'Jobs', [
      route({
        method: 'post',
        path: '/',
        operationId: 'enqueueJob',
        summary: 'Enqueue a job',
        access: 'public',
        status: 202,
        handler: async () => {},
      }),
    ]);
    const own = createRegistry();
    registerRoutes(own, jobs);
    const [jobRoute] = own.definitions.flatMap((d) => (d.type === 'route' ? [d.route] : []));
    expect(jobRoute.responses['202']).toMatchObject({ description: 'Accepted' });

    const jobApp = express();
    jobApp.use(
      '/jobs',
      mountRoutes(
        jobs,
        createAuthenticate(new AccessTokenService(testConfig().auth.jwt)),
        (_req, _res, next) => next(),
      ),
    );
    const res = await request(jobApp).post('/jobs');
    expect(res.status).toBe(202);
    expect(res.text).toBe('');
  });
});
