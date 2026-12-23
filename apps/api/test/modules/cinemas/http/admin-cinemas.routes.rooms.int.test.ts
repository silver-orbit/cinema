import { AccessTokenService } from '@/common/auth';
import type { Role } from '@repo/contracts';
import { useTestDb } from '@test/support/database';
import { makeCinemaRow } from '@test/support/factories/cinemas';
import { makeUserRow } from '@test/support/factories/users';
import { adminBearer, createTestApp, testConfig } from '@test/support/helpers';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeEach, expect, it } from 'vitest';

const { db } = useTestDb();
const app = createTestApp({ db });
let adminToken: string;

beforeEach(async () => {
  const admin = makeUserRow();
  await db('users').insert({ ...admin, role: 'admin' });
  adminToken = await adminBearer(db, admin.id);
});

async function userBearer(role: Role, cinemaId?: string) {
  const user = makeUserRow();
  await db('users').insert({
    ...user,
    role,
    cinema_id: cinemaId ?? null,
  });
  const sessionId = randomUUID();
  const later = new Date(Date.now() + 600_000);
  await db('auth_sessions').insert({
    id: sessionId,
    user_id: user.id,
    remember: false,
    last_refreshed_at: new Date(),
    idle_expires_at: later,
    absolute_expires_at: later,
  });
  const token = await new AccessTokenService(testConfig().auth.jwt).issue({
    userId: user.id,
    sessionId,
    role,
    cinemaId,
  });
  return `Bearer ${token}`;
}

it('creates draft rooms, normalizes their codes and limits reads and writes by cinema', async () => {
  const cinemaA = makeCinemaRow();
  const cinemaB = makeCinemaRow();
  await db('cinemas').insert([cinemaA, cinemaB]);
  // Create draft room with uppercased code
  const createRes = await request(app)
    .post(`/api/v1/admin/cinemas/${cinemaA.id}/rooms`)
    .set('authorization', adminToken)
    .send({
      code: '  hall-01 ',
      name: '  IMAX Hall 1  ',
      experiences: ['STANDARD', 'IMAX'],
      supports3D: true,
    })
    .expect(201);

  expect((createRes.body as { data: object }).data).toMatchObject({
    cinemaId: cinemaA.id,
    code: 'HALL-01',
    name: 'IMAX Hall 1',
    experiences: ['STANDARD', 'IMAX'],
    supports3D: true,
    status: 'draft',
    sellable: false,
    publishedLayout: null,
  });

  // Duplicate code in same cinema -> 409, different cinema -> 201
  const dupRes = await request(app)
    .post(`/api/v1/admin/cinemas/${cinemaA.id}/rooms`)
    .set('authorization', adminToken)
    .send({ code: 'hall-01', name: 'Dup' })
    .expect(409);
  expect((dupRes.body as { code: string }).code).toBe('ROOM.CODE_TAKEN');

  await request(app)
    .post(`/api/v1/admin/cinemas/${cinemaB.id}/rooms`)
    .set('authorization', adminToken)
    .send({ code: 'hall-01', name: 'Other Cinema Hall' })
    .expect(201);

  // Staff scope checks: 200 inside assigned cinema, 404 outside scope, 403 on write
  const staffA = await userBearer('staff', cinemaA.id);
  await request(app)
    .get(`/api/v1/admin/cinemas/${cinemaA.id}/rooms`)
    .set('authorization', staffA)
    .expect(200);
  await request(app)
    .get(`/api/v1/admin/cinemas/${cinemaB.id}/rooms`)
    .set('authorization', staffA)
    .expect(404);
  await request(app)
    .post(`/api/v1/admin/cinemas/${cinemaA.id}/rooms`)
    .set('authorization', staffA)
    .send({ code: 'P99', name: 'Denied' })
    .expect(403);
});
