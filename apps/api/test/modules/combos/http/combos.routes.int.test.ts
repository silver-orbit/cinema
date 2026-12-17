import { randomUUID } from 'node:crypto';
import type { Role } from '@repo/contracts';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AccessTokenService } from '@/common/auth';
import { CombosRepository } from '@/modules/combos';
import { COMBO_ERROR_CODE } from '@/modules/combos/combos.errors';
import type { ComboResponse } from '@/modules/combos/http/combos.dto';
import { useTestDb } from '@test/support/database';
import { makeCinemaRow } from '@test/support/factories/cinemas';
import { makeUserRow } from '@test/support/factories/users';
import { adminBearer, createTestApp, testConfig } from '@test/support/helpers';

const { db } = useTestDb();
const app = createTestApp({ db });
const combosRepo = new CombosRepository(db);
const path = '/api/v1/combos';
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

const create = (body: object, token = adminToken) =>
  request(app).post(path).set('authorization', token).send(body);
const get = (id: string, token = adminToken) =>
  request(app).get(`${path}/${id}`).set('authorization', token);
const patch = (id: string, body: object, token = adminToken) =>
  request(app).patch(`${path}/${id}`).set('authorization', token).send(body);
const remove = (id: string, token = adminToken) =>
  request(app).delete(`${path}/${id}`).set('authorization', token);
const list = (query = '', token = adminToken) =>
  request(app)
    .get(query ? `${path}?${query}` : path)
    .set('authorization', token);

async function auditActions(targetId: string) {
  const rows = await db('audit_logs')
    .where({ target_type: 'combo', target_id: targetId })
    .orderBy('created_at');
  return rows.map((row: { action: string }) => row.action);
}

describe('/api/v1/combos with Postgres', () => {
  it('validates price/imageUrl, normalizes & enforces unique code, strips unwhitelisted fields, and records audit logs', async () => {
    const created = await create({
      code: '  cb-solo  ',
      name: '  Combo Solo  ',
      description: '1 bắp + 1 nước',
      imageUrl: 'https://cdn.example.com/combos/solo.png',
      price: 79_000,
      cinemaId: randomUUID(),
      priceOverride: 10_000,
    }).expect(201);

    const { id } = (created.body as ComboResponse).data;
    expect(created.body.data).toMatchObject({
      code: 'CB-SOLO',
      name: 'Combo Solo',
      description: '1 bắp + 1 nước',
      imageUrl: 'https://cdn.example.com/combos/solo.png',
      price: 79_000,
      status: 'active',
    });
    expect(created.body.data).not.toHaveProperty('cinemaId');
    expect(created.body.data).not.toHaveProperty('priceOverride');

    // Duplicate code (case-insensitive after normalization) -> 409 COMBO.CODE_TAKEN
    const dup = await create({
      code: 'cb-solo',
      name: 'Duplicate Solo',
      price: 60_000,
    }).expect(409);
    expect(dup.body.code).toBe(COMBO_ERROR_CODE.CODE_TAKEN);

    // Invalid price or URL -> 400
    for (const badPrice of [-1, 50_000.5]) {
      await create({ code: 'CB-BAD', name: 'Bad', price: badPrice }).expect(400);
      await patch(id, { price: badPrice }).expect(400);
    }
    for (const badUrl of ['not-a-url', 'ftp://cdn.example.com/x.png']) {
      await create({ code: 'CB-BAD', name: 'Bad', price: 10_000, imageUrl: badUrl }).expect(400);
      await patch(id, { imageUrl: badUrl }).expect(400);
    }

    // PATCH with only unwhitelisted fields -> 400
    await patch(id, { cinemaId: randomUUID(), priceOverride: 0 }).expect(400);

    // PATCH updates allowed fields, clears nullable ones, and strips unwhitelisted fields
    const updated = await patch(id, {
      name: 'Combo Solo Lớn',
      description: null,
      price: 89_000,
      cinemaId: randomUUID(),
    }).expect(200);
    expect(updated.body.data).toMatchObject({
      id,
      code: 'CB-SOLO',
      name: 'Combo Solo Lớn',
      description: null,
      price: 89_000,
    });

    const fetched = await get(id).expect(200);
    expect(fetched.body.data.name).toBe('Combo Solo Lớn');
    expect(await auditActions(id)).toEqual(['combo.create', 'combo.update']);
  });

  it('stops new sales when deactivated while preserving cinema offerings, and blocks deletion while referenced', async () => {
    const created = await create({
      code: 'CB-COUPLE',
      name: 'Combo Couple',
      price: 129_000,
    }).expect(201);
    const { id } = (created.body as ComboResponse).data;

    const cinema = makeCinemaRow();
    await db('cinemas').insert(cinema);
    await db('cinema_combos').insert({
      cinema_id: cinema.id,
      combo_id: id,
      active: true,
      price_override: 119_000,
    });

    expect(await combosRepo.findAvailableByCinema(cinema.id)).toMatchObject([
      { id, code: 'CB-COUPLE', price: 119_000 },
    ]);

    // Deactivating catalog combo stops new sales without losing cinema_combos configuration
    const deactivated = await patch(id, { status: 'inactive' }).expect(200);
    expect(deactivated.body.data.status).toBe('inactive');
    expect(await combosRepo.findAvailableByCinema(cinema.id)).toEqual([]);
    expect(
      await db('cinema_combos').where({ cinema_id: cinema.id, combo_id: id }).first(),
    ).toMatchObject({
      active: true,
      price_override: 119_000,
    });

    // Deleting while referenced by cinema_combos -> 409 COMBO.IN_USE (no cascade loss)
    const blocked = await remove(id).expect(409);
    expect(blocked.body.code).toBe(COMBO_ERROR_CODE.IN_USE);
    expect(await db('cinema_combos').where({ combo_id: id })).toHaveLength(1);

    // Removing cinema_combos reference allows deletion and records combo.delete
    await db('cinema_combos').where({ combo_id: id }).delete();
    await remove(id).expect(204);
    await get(id).expect(404);
    expect(await auditActions(id)).toEqual(['combo.create', 'combo.status_change', 'combo.delete']);
  });

  it('supports filtering (q, status), sorting, paging, and enforces admin vs staff/manager/customer permissions', async () => {
    await create({ code: 'CB-100', name: 'Combo 100% Bắp', price: 60_000 }).expect(201);
    const second = await create({
      code: 'CB-VIP',
      name: 'Combo VIP',
      price: 150_000,
      status: 'inactive',
    }).expect(201);
    await create({ code: 'CB-FAMILY', name: 'Combo Gia Đình', price: 199_000 }).expect(201);

    const activeOnly = await list('status=active&sort=price:desc').expect(200);
    expect(activeOnly.body.data.map((c: { code: string }) => c.code)).toEqual([
      'CB-FAMILY',
      'CB-100',
    ]);

    const literalPercent = await list('q=100%25').expect(200);
    expect(literalPercent.body.data.map((c: { code: string }) => c.code)).toEqual(['CB-100']);

    const paged = await list('sort=price:asc&limit=2&page=1').expect(200);
    expect(paged.body.meta).toMatchObject({ page: 1, limit: 2, total: 3 });
    expect(paged.body.data.map((c: { code: string }) => c.code)).toEqual(['CB-100', 'CB-VIP']);

    // Permissions: unauthenticated -> 401; customer -> 403; staff/manager -> 200 on GET, 403 on write
    await request(app).get(path).expect(401);

    const customerToken = await userBearer('customer');
    await list('', customerToken).expect(403);
    await get(second.body.data.id, customerToken).expect(403);
    await create({ code: 'CB-CUST', name: 'Cust', price: 10_000 }, customerToken).expect(403);

    const cinema = makeCinemaRow();
    await db('cinemas').insert(cinema);
    const staffToken = await userBearer('staff', cinema.id);
    const managerToken = await userBearer('manager', cinema.id);

    await list('', staffToken).expect(200);
    await get(second.body.data.id, managerToken).expect(200);

    for (const token of [staffToken, managerToken]) {
      await create({ code: 'CB-NOPE', name: 'Nope', price: 10_000 }, token).expect(403);
      await patch(second.body.data.id, { name: 'Nope' }, token).expect(403);
      await remove(second.body.data.id, token).expect(403);
    }
  });
});

it('records one creation when two identical PUTs race on a new offering', async () => {
  const cinema = makeCinemaRow();
  const comboId = randomUUID();
  await db('cinemas').insert(cinema);
  await db('combos').insert({ id: comboId, code: 'DEMO', name: 'Popcorn', price: 50000 });
  const put = () =>
    Promise.resolve(
      request(app)
        .put(`/api/v1/cinemas/${cinema.id}/combos/${comboId}`)
        .set('authorization', adminToken)
        .send({ active: true, priceOverride: 0 }),
    );

  const trx = await db.transaction();
  await trx.raw('LOCK TABLE cinema_combos IN SHARE MODE');
  const responses = Promise.all([put(), put()]);
  try {
    // Hold the first insert until both writers are waiting in this test schema.
    await vi.waitFor(
      async () => {
        const writers = await trx('pg_catalog.pg_locks')
          .whereRaw("relation = 'cinemas'::regclass AND mode = 'RowShareLock'")
          .whereRaw('cardinality(pg_blocking_pids(pid)) > 0')
          .pluck('pid');
        expect(writers).toHaveLength(2);
      },
      { timeout: 3000, interval: 20 },
    );
  } finally {
    await trx.rollback();
  }
  expect((await responses).map((r) => r.status)).toEqual([200, 200]);
  expect(await db('cinema_combos').select('price_override')).toEqual([{ price_override: 0 }]);
  expect(
    await db('audit_logs')
      .where({ target_key: `${cinema.id}:${comboId}` })
      .pluck('action'),
  ).toEqual(['cinema_combo.create']);
});
