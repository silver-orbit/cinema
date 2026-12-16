import { randomUUID } from 'node:crypto';
import type { Role } from '@repo/contracts';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { AccessTokenService } from '@/common/auth';
import { SEAT_TYPE_ERROR_CODE } from '@/modules/cinemas/seat-types.errors';
import { useTestDb } from '@test/support/database';
import { makeCinemaRow } from '@test/support/factories/cinemas';
import { makeUserRow } from '@test/support/factories/users';
import { adminBearer, createTestApp, testConfig } from '@test/support/helpers';

const { db } = useTestDb();
const app = createTestApp({ db });
const path = '/api/v1/seat-types';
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
const patch = (code: string, body: object, token = adminToken) =>
  request(app).patch(`${path}/${code}`).set('authorization', token).send(body);
const remove = (code: string, token = adminToken) =>
  request(app).delete(`${path}/${code}`).set('authorization', token);
const list = (query = '', token = adminToken) =>
  request(app)
    .get(query ? `${path}?${query}` : path)
    .set('authorization', token);

async function auditActions(targetKey: string) {
  const rows = await db('audit_logs')
    .where({ target_type: 'seat_type', target_key: targetKey })
    .orderBy('created_at');
  return rows.map((row: { action: string }) => row.action);
}

describe('/api/v1/seat-types with Postgres', () => {
  it('normalizes code, keeps width/maxOccupancy independent, rejects out-of-range dimensions, enforces unique & immutable code, and audits via targetKey', async () => {
    const created = await create({
      code: '  sofa_vip  ',
      name: '  Sofa VIP  ',
      width: 3,
      maxOccupancy: 2,
    }).expect(201);

    expect(created.body.data).toMatchObject({
      code: 'SOFA_VIP',
      name: 'Sofa VIP',
      width: 3,
      maxOccupancy: 2,
    });

    // Duplicate code (case-insensitive after normalization) -> 409 SEAT_TYPE.CODE_TAKEN
    const dup = await create({
      code: 'sofa_vip',
      name: 'Duplicate',
      width: 1,
      maxOccupancy: 1,
    }).expect(409);
    expect(dup.body.code).toBe(SEAT_TYPE_ERROR_CODE.CODE_TAKEN);

    // 0, negative, decimal, > 4 rejected with 400
    for (const invalid of [0, -1, 1.5, 5]) {
      await create({ code: 'BAD', name: 'Bad', width: invalid, maxOccupancy: 1 }).expect(400);
      await patch('SOFA_VIP', { maxOccupancy: invalid }).expect(400);
    }

    // Lower-case :code in URL is normalized; `code` in PATCH body is ignored so code stays immutable
    const updated = await patch('sofa_vip', {
      code: 'HACKED',
      name: 'Sofa Grand',
      width: 4,
      maxOccupancy: 3,
    }).expect(200);
    expect(updated.body.data).toMatchObject({
      code: 'SOFA_VIP',
      name: 'Sofa Grand',
      width: 4,
      maxOccupancy: 3,
    });

    expect(await auditActions('SOFA_VIP')).toEqual(['seat_type.create', 'seat_type.update']);
  });

  it('blocks reshaping or deleting when used by seats, allows renaming, and blocks deleting when referenced by price lists', async () => {
    await create({ code: 'COUPLE', name: 'Ghế đôi', width: 2, maxOccupancy: 2 }).expect(201);
    await create({ code: 'VIP', name: 'Ghế VIP', width: 1, maxOccupancy: 1 }).expect(201);

    // Reference COUPLE from a room layout seat
    const cinema = makeCinemaRow();
    const roomId = randomUUID();
    const layoutId = randomUUID();
    await db('cinemas').insert(cinema);
    await db('rooms').insert({ id: roomId, cinema_id: cinema.id, code: 'R1', name: 'Room 1' });
    await db('room_layouts').insert({
      id: layoutId,
      room_id: roomId,
      version: 1,
      status: 'draft',
      grid_rows: 5,
      grid_cols: 8,
    });
    await db('seats').insert({
      layout_id: layoutId,
      seat_type_code: 'COUPLE',
      x: 0,
      y: 0,
      row_label: 'A',
      column_number: 1,
    });

    // Changing width or maxOccupancy when seats exist -> 409 SEAT_TYPE.IN_USE
    const badWidth = await patch('COUPLE', { width: 3 }).expect(409);
    expect(badWidth.body.code).toBe(SEAT_TYPE_ERROR_CODE.IN_USE);
    const badOccupancy = await patch('COUPLE', { maxOccupancy: 1 }).expect(409);
    expect(badOccupancy.body.code).toBe(SEAT_TYPE_ERROR_CODE.IN_USE);

    // Renaming while in use succeeds
    const renamed = await patch('COUPLE', { name: 'Ghế đôi Sweetbox' }).expect(200);
    expect(renamed.body.data).toMatchObject({
      code: 'COUPLE',
      name: 'Ghế đôi Sweetbox',
      width: 2,
      maxOccupancy: 2,
    });

    // Deleting COUPLE while referenced by seats -> 409 SEAT_TYPE.IN_USE
    const delInSeats = await remove('COUPLE').expect(409);
    expect(delInSeats.body.code).toBe(SEAT_TYPE_ERROR_CODE.IN_USE);

    // Reference VIP from seat_prices only -> DELETE blocked with 409 SEAT_TYPE.IN_USE
    const priceListId = randomUUID();
    await db('price_lists').insert({
      id: priceListId,
      name: 'Standard Pricing',
      valid_from: '2026-12-01',
    });
    await db('seat_prices').insert({
      price_list_id: priceListId,
      seat_type_code: 'VIP',
      amount: 95_000,
    });

    const delInPrices = await remove('VIP').expect(409);
    expect(delInPrices.body.code).toBe(SEAT_TYPE_ERROR_CODE.IN_USE);

    // Removing the price list frees VIP so DELETE succeeds and records audit
    await db('price_lists').where({ id: priceListId }).delete();
    await remove('vip').expect(204);
    await patch('VIP', { name: 'Gone' }).expect(404);
    expect(await auditActions('VIP')).toEqual(['seat_type.create', 'seat_type.delete']);
  });

  it('supports filtering (q, width, maxOccupancy), sorting, paging, and enforces admin vs staff/customer permissions', async () => {
    await create({ code: 'STANDARD', name: 'Ghế 100% Thường', width: 1, maxOccupancy: 1 }).expect(
      201,
    );
    await create({ code: 'RECLINER', name: 'Ghế nằm đơn', width: 2, maxOccupancy: 1 }).expect(201);
    await create({ code: 'COUPLE', name: 'Ghế đôi', width: 2, maxOccupancy: 2 }).expect(201);

    // Filter width=2 & maxOccupancy=1 -> only RECLINER
    const filtered = await list('width=2&maxOccupancy=1').expect(200);
    expect(filtered.body.data.map((s: { code: string }) => s.code)).toEqual(['RECLINER']);

    // Literal % search in q
    const literalQ = await list('q=100%25').expect(200);
    expect(literalQ.body.data.map((s: { code: string }) => s.code)).toEqual(['STANDARD']);

    // Sort by width:desc (tie-broken by code:asc) + pagination
    const page1 = await list('sort=width:desc&limit=2&page=1').expect(200);
    expect(page1.body.meta).toMatchObject({ page: 1, limit: 2, total: 3 });
    expect(page1.body.data.map((s: { code: string }) => s.code)).toEqual(['COUPLE', 'RECLINER']);

    // Permissions: unauthenticated -> 401; customer -> 403; staff -> 200 on GET, 403 on write
    await request(app).get(path).expect(401);

    const customerToken = await userBearer('customer');
    await list('', customerToken).expect(403);
    await create({ code: 'CUST', name: 'Cust', width: 1, maxOccupancy: 1 }, customerToken).expect(
      403,
    );

    const cinema = makeCinemaRow();
    await db('cinemas').insert(cinema);
    const staffToken = await userBearer('staff', cinema.id);
    const staffList = await list('', staffToken).expect(200);
    expect(staffList.body.meta.total).toBe(3);

    await create({ code: 'STAFF', name: 'Staff', width: 1, maxOccupancy: 1 }, staffToken).expect(
      403,
    );
    await patch('STANDARD', { name: 'Nope' }, staffToken).expect(403);
    await remove('STANDARD', staffToken).expect(403);
  });
});
