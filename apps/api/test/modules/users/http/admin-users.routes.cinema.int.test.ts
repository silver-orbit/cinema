import {
  AccessTokenService,
  createAuthenticate,
  inCinemaScope,
  scopeToCinema,
} from '@/common/auth';
import { defineRoutes, mountRoutes, route } from '@/common/http';
import { checkAccess } from '@/modules/auth/http/check-access';
import { AuthRepository } from '@/modules/auth/model/auth.repository';
import { hasCurrentAccess } from '@/modules/auth/services/check-access';
import { AccessScopesReader } from '@/modules/users/model/access-scopes.reader';
import { z } from '@/openapi';
import { createErrorHandler, ResourceNotFoundException } from '@repo/backend';
import { useTestDb } from '@test/support/database';
import { makeCinemaRow } from '@test/support/factories/cinemas';
import { makeUserRow } from '@test/support/factories/users';
import { adminBearer, createTestApp, testConfig } from '@test/support/helpers';
import express from 'express';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';

const { db } = useTestDb();
const a = makeCinemaRow();
const b = makeCinemaRow();
const admin = makeUserRow();
const app = createTestApp({ db });
let authorization: string;
beforeEach(async () => {
  await db('cinemas').insert([a, b]);
  await db('users').insert({ ...admin, role: 'admin' });
  authorization = await adminBearer(db, admin.id);
});

const assign = (id: string, cinemaId: string) =>
  request(app)
    .put('/api/v1/admin/users/' + id + '/cinema')
    .set('authorization', authorization)
    .send({ cinemaId });
const role = (id: string, body: object) =>
  request(app)
    .patch('/api/v1/admin/users/' + id + '/role')
    .set('authorization', authorization)
    .send(body);

// Exercise the middleware used by upcoming showtime routes without adding a production endpoint.
const operational = express();
const tokens = new AccessTokenService(testConfig().auth.jwt);
const routes = defineRoutes(
  '/operations',
  'Operations',
  (['get', 'patch'] as const).map((method) =>
    route({
      method,
      path: '/:id',
      operationId: method + 'Operation',
      summary: 'Check cinema access',
      access: method === 'get' ? 'showtimes:read' : 'showtimes:manage',
      request: { params: z.object({ id: z.uuid() }) },
      status: 204,
      handler: async ({ auth, params }) => {
        if (!inCinemaScope(auth, params.id)) throw new ResourceNotFoundException();
      },
    }),
  ),
);
operational.use(
  mountRoutes(
    routes,
    createAuthenticate(tokens),
    checkAccess((ctx) =>
      hasCurrentAccess(ctx, new AccessScopesReader(db), new AuthRepository(db), () => new Date()),
    ),
  ),
);
operational.use(createErrorHandler());

describe('employee cinema scope', () => {
  it('requires a valid cinema, carries it across cinema roles and clears it for a customer', async () => {
    const user = makeUserRow();
    await db('users').insert(user);
    await assign(user.id, a.id).expect(422);
    await role(user.id, { role: 'staff' }).expect(422);
    await role(user.id, { role: 'staff', cinemaId: randomUUID() }).expect(404);
    await db('cinemas').where({ id: b.id }).update({ status: 'closed' });
    await role(user.id, { role: 'staff', cinemaId: b.id }).expect(404);
    await role(user.id, { role: 'staff', cinemaId: a.id }).expect(200);
    expect((await role(user.id, { role: 'manager' }).expect(200)).body.data.cinemaId).toBe(a.id);
    await expect(db('cinemas').where({ id: a.id }).delete()).rejects.toMatchObject({
      code: '23503',
    });
    await role(user.id, { role: 'customer', cinemaId: a.id }).expect(422);
    expect((await role(user.id, { role: 'customer' }).expect(200)).body.data.cinemaId).toBeNull();
    expect(await db('audit_logs').where({ target_id: user.id })).toHaveLength(3);
  });

  it('enforces the cinema on read/write and rejects old credentials after reassignment', async () => {
    const employee = {
      email: 'manager@example.com',
      fullName: 'Manager',
      role: 'manager',
      password: 'first-password',
    };
    const create = (body: object) =>
      request(app).post('/api/v1/admin/users').set('authorization', authorization).send(body);
    await create(employee).expect(422);
    await create({ ...employee, role: 'admin', cinemaId: a.id }).expect(422);
    const created = await create({ ...employee, cinemaId: a.id }).expect(201);
    const { id } = created.body.data as { id: string };
    const login = () =>
      request(app)
        .post('/api/v1/auth/login')
        .send({ email: employee.email, password: employee.password })
        .expect(200);
    const signedIn = await login();
    const { accessToken } = signedIn.body.data as { accessToken: string };
    const auth = await tokens.verify(accessToken);
    expect(auth && scopeToCinema(auth)).toBe(a.id);
    const bearer = 'Bearer ' + accessToken;
    await assign(id, a.id).expect(200);
    for (const method of ['get', 'patch'] as const) {
      await request(operational)
        [method]('/' + a.id)
        .set('authorization', bearer)
        .expect(204);
      await request(operational)
        [method]('/' + b.id)
        .set('authorization', bearer)
        .expect(404);
    }
    await request(app)
      .put('/api/v1/admin/users/' + id + '/cinema')
      .set('authorization', bearer)
      .send({ cinemaId: b.id })
      .expect(403);
    await assign(id, b.id).expect(200);
    await assign(id, b.id).expect(200);
    expect(await db('audit_logs').where({ action: 'user.cinema_change' })).toMatchObject([
      { cinema_id: b.id, changes: { cinemaId: [a.id, b.id] } },
    ]);
    expect(await db('auth_sessions').where({ user_id: id }).pluck('revoked_reason')).toEqual([
      'cinema_changed',
    ]);
    await request(operational)
      .get('/' + a.id)
      .set('authorization', bearer)
      .expect(401);
    const cookie = (signedIn.headers['set-cookie'] as unknown as string[])[0].split(';')[0];
    await request(app)
      .post('/api/v1/auth/refresh')
      .set('origin', 'http://localhost:5173')
      .set('cookie', cookie)
      .expect(401);
    const fresh = (await login()).body.data as { accessToken: string };
    await request(operational)
      .get('/' + b.id)
      .set('authorization', 'Bearer ' + fresh.accessToken)
      .expect(204);
    await role(id, { role: 'customer' }).expect(200);
    await request(operational)
      .get('/' + b.id)
      .set('authorization', 'Bearer ' + fresh.accessToken)
      .expect(401);
  });
});
