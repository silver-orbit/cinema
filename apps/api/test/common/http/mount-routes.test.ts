import { createErrorHandler, createHttpLogger, createLogger } from '@repo/backend';
import cookieParser from 'cookie-parser';
import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { AccessTokenService, createAuthenticate } from '@/common/auth';
import { mountRoutes } from '@/common/http';
import { items, received } from '@test/support/factories/routes';
import { bearer, TEST_USER_ID, testConfig, testEnv } from '@test/support/helpers';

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
