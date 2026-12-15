import { randomUUID } from 'node:crypto';
import { createErrorHandler, ResourceNotFoundException } from '@repo/backend';
import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  AccessTokenService,
  createAuthenticate,
  inCinemaScope,
  scopeToCinema,
} from '@/common/auth';
import { defineRoutes, mountRoutes, route } from '@/common/http';
import { createCheckAccess } from '@/modules/auth';
import { AccessScopesReader } from '@/modules/users';
import { z } from '@/openapi';
import { useTestDb } from './database';
import { makeCinemaRow } from './factories/cinemas';
import { makeUserRow } from './factories/users';
import { adminBearer, createTestApp, testConfig } from './helpers';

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
    .put('/api/v1/users/' + id + '/cinema')
    .set('authorization', authorization)
    .send({ cinemaId });
const role = (id: string, body: object) =>
  request(app)
    .patch('/api/v1/users/' + id + '/role')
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
    createCheckAccess(db, new AccessScopesReader(db)),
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
      request(app).post('/api/v1/users').set('authorization', authorization).send(body);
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
      .put('/api/v1/users/' + id + '/cinema')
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

describe('cinema scope migration', () => {
  it('rolls back missing assignments and upgrades demo and explicitly mapped employees, including banned staff', async () => {
    const migration = await import('@/db/migrations/20261215000200_add_cinema_scope');
    await db.transaction(migration.down);
    const demo = makeUserRow({ email: 'demo-manager@cinema.local' });
    const staff = makeUserRow();
    await db('users').insert([
      { ...demo, role: 'manager' },
      { ...staff, role: 'staff', status: 'banned' },
    ]);
    await expect(db.transaction(migration.up)).rejects.toThrow(
      /Missing cinema assignment \(staff=1\)/,
    );
    expect(await db('users').columnInfo()).not.toHaveProperty('cinema_id');
    expect(await db('cinemas').where({ slug: 'cinema-demo' })).toHaveLength(0);
    await db.raw(
      'CREATE TABLE employee_cinema_backfill (user_id uuid PRIMARY KEY, cinema_id uuid NOT NULL)',
    );
    await db('employee_cinema_backfill').insert({ user_id: staff.id, cinema_id: randomUUID() });
    await expect(db.transaction(migration.up)).rejects.toThrow(/Invalid or duplicate/);
    await db('employee_cinema_backfill').update({ cinema_id: a.id });
    await db.transaction(migration.up);
    await db.raw('DROP TABLE employee_cinema_backfill');
    expect(await db('users').where({ id: staff.id }).first()).toMatchObject({
      cinema_id: a.id,
      status: 'banned',
    });
    const [demoId] = await db('cinemas').where({ slug: 'cinema-demo' }).pluck<string[]>('id');
    expect(await db('users').where({ id: demo.id }).pluck('cinema_id')).toEqual([demoId]);
    await expect(
      db('users').where({ id: staff.id }).update({ cinema_id: null }),
    ).rejects.toMatchObject({ code: '23514' });
    await expect(
      db('users').where({ id: admin.id }).update({ cinema_id: a.id }),
    ).rejects.toMatchObject({ code: '23514' });
    await expect(db('cinemas').where({ id: a.id }).delete()).rejects.toMatchObject({
      code: '23503',
    });
  });
});
