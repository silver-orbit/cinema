import { AccessTokenService } from '@/common/auth';
import type { Role } from '@repo/contracts';
import { useTestDb } from '@test/support/database';
import { createScreeningSeatGridFixture, insertOrderForSeat } from '@test/support/factories/seats';
import { makeUserRow } from '@test/support/factories/users';
import { adminBearer, createTestApp, testConfig } from '@test/support/helpers';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';

async function userBearer(
  db: ReturnType<typeof useTestDb>['db'],
  userId: string,
  role: Role,
  cinemaId?: string,
) {
  const sessionId = randomUUID();
  const later = new Date(Date.now() + 600_000);
  await db('auth_sessions').insert({
    id: sessionId,
    user_id: userId,
    remember: false,
    last_refreshed_at: new Date(),
    idle_expires_at: later,
    absolute_expires_at: later,
  });
  const token = await new AccessTokenService(testConfig().auth.jwt).issue({
    userId,
    sessionId,
    role,
    cinemaId,
  });
  return `Bearer ${token}`;
}

const { db } = useTestDb();
const app = createTestApp({ db });

describe('Admin seat status (integration)', () => {
  const admin = makeUserRow();
  let adminToken: string;

  beforeEach(async () => {
    await db('users').insert({ ...admin, role: 'admin' });
    adminToken = await adminBearer(db, admin.id);
  });

  it('PATCH /admin/seats/:id/status enforces auth, 404, strict body, 409 on active claims, and audits inside transaction', async () => {
    const fixture = await createScreeningSeatGridFixture(db);
    const staff = makeUserRow();
    await db('users').insert({ ...staff, role: 'staff', cinema_id: fixture.cinemaId });
    const staffToken = await userBearer(db, staff.id, 'staff', fixture.cinemaId);

    // 401 unauthenticated
    await request(app)
      .patch(`/api/v1/admin/seats/${fixture.seats.singleSeatId}/status`)
      .send({ status: 'inactive' })
      .expect(401);

    // 403 insufficient role
    await request(app)
      .patch(`/api/v1/admin/seats/${fixture.seats.singleSeatId}/status`)
      .set('authorization', staffToken)
      .send({ status: 'inactive' })
      .expect(403);

    // 404 unknown seat
    const missing = await request(app)
      .patch(`/api/v1/admin/seats/${randomUUID()}/status`)
      .set('authorization', adminToken)
      .send({ status: 'inactive' })
      .expect(404);
    expect(missing.body.code).toBe('SEAT.NOT_FOUND');

    // 400 rejects structural edits via strict body schema
    await request(app)
      .patch(`/api/v1/admin/seats/${fixture.seats.singleSeatId}/status`)
      .set('authorization', adminToken)
      .send({ status: 'inactive', x: 5 })
      .expect(400);

    // Active hold blocks deactivation with 409
    await insertOrderForSeat(
      db,
      fixture.showtimeId,
      fixture.retiredLayoutId,
      fixture.seats.coupleSeatId,
      {
        status: 'pending',
        expiresAt: new Date(Date.now() + 120_000),
      },
    );
    const conflict = await request(app)
      .patch(`/api/v1/admin/seats/${fixture.seats.coupleSeatId}/status`)
      .set('authorization', adminToken)
      .send({ status: 'inactive' })
      .expect(409);
    expect(conflict.body.code).toBe('SEAT.IN_USE');

    // Unclaimed seat succeeds and writes audit_logs
    const ok = await request(app)
      .patch(`/api/v1/admin/seats/${fixture.seats.singleSeatId}/status`)
      .set('authorization', adminToken)
      .send({ status: 'inactive' })
      .expect(200);
    expect(ok.body.data).toMatchObject({
      id: fixture.seats.singleSeatId,
      status: 'inactive',
      width: 1,
      maxOccupancy: 1,
    });

    const audit = await db('audit_logs')
      .where({ action: 'seat.status_change', target_id: fixture.seats.singleSeatId })
      .first<{ changes: unknown }>('changes');
    expect(audit?.changes).toEqual({ status: ['active', 'inactive'] });
  });

  it('PATCH /admin/seats/:id/status rejects activation when an on-sale screening lacks a base price and allows chain fallback or 0 price', async () => {
    const fixture = await createScreeningSeatGridFixture(db);
    await db('seats').where({ id: fixture.seats.tripleSeatId }).update({ status: 'inactive' });

    const cinemaListId = randomUUID();
    await db('price_lists').insert({
      id: cinemaListId,
      name: 'Cinema List',
      cinema_id: fixture.cinemaId,
      valid_from: '2098-12-01',
    });
    await db('seat_prices').insert([
      { price_list_id: cinemaListId, seat_type_code: 'STANDARD', amount: 70000 },
      { price_list_id: cinemaListId, seat_type_code: 'COUPLE', amount: 150000 },
    ]);

    const rejected = await request(app)
      .patch(`/api/v1/admin/seats/${fixture.seats.tripleSeatId}/status`)
      .set('authorization', adminToken)
      .send({ status: 'active' })
      .expect(409);
    expect(rejected.body.code).toBe('SEAT.MISSING_PRICE');

    const seatAfterReject = await db('seats')
      .where({ id: fixture.seats.tripleSeatId })
      .first<{ status: string }>('status');
    expect(seatAfterReject?.status).toBe('inactive');
    const auditsAfterReject = await db('audit_logs').where({
      action: 'seat.status_change',
      target_id: fixture.seats.tripleSeatId,
    });
    expect(auditsAfterReject).toHaveLength(0);

    // Chain-wide fallback with 0 base price allows activation.
    const chainListId = randomUUID();
    await db('price_lists').insert({
      id: chainListId,
      name: 'Chain Fallback',
      cinema_id: null,
      valid_from: '2098-12-01',
    });
    await db('seat_prices').insert({
      price_list_id: chainListId,
      seat_type_code: 'TRIPLE',
      amount: 0,
    });

    const ok = await request(app)
      .patch(`/api/v1/admin/seats/${fixture.seats.tripleSeatId}/status`)
      .set('authorization', adminToken)
      .send({ status: 'active' })
      .expect(200);
    expect(ok.body.data.status).toBe('active');

    const audit = await db('audit_logs')
      .where({ action: 'seat.status_change', target_id: fixture.seats.tripleSeatId })
      .first<{ changes: unknown }>('changes');
    expect(audit?.changes).toEqual({ status: ['inactive', 'active'] });
  });
});
