import { createHash, randomUUID } from 'node:crypto';
import type { Role } from '@repo/contracts';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { AccessTokenService } from '@/common/auth';
import { useTestDb } from '@test/support/database';
import { createOrderFixture } from '@test/support/factories/orders';
import { createScreeningSeatGridFixture } from '@test/support/factories/seats';
import { makeUserRow } from '@test/support/factories/users';
import { adminBearer, createTestApp, testConfig } from '@test/support/helpers';
import { OrdersRepository } from '@/modules/orders/model/orders.repository';
import {
  guestOwner,
  newBookingCode,
  newGuestSession,
} from '@/modules/orders/services/order-identity';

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

async function insertOrderForSeat(
  showtimeId: string,
  layoutId: string,
  seatId: string,
  options: {
    status: 'pending' | 'pending_payment' | 'paid' | 'expired' | 'cancelled';
    createdAt?: Date;
    expiresAt: Date;
    confirmedAt?: Date | null;
    paymentExpiresAt?: Date | null;
    paidAt?: Date | null;
    releasedAt?: Date | null;
  },
) {
  const orderId = randomUUID();
  const createdAt = options.createdAt ?? new Date(options.expiresAt.getTime() - 300_000);
  const { guestSessionHash } = guestOwner(newGuestSession());
  const requestHash = createHash('sha256').update(orderId).digest('hex');

  await db('orders').insert({
    id: orderId,
    booking_code: newBookingCode(),
    showtime_id: showtimeId,
    user_id: null,
    guest_session_hash: guestSessionHash,
    contact_name: 'Private Guest',
    contact_email: 'private@example.com',
    cinema_name: 'Cinema',
    room_name: 'Room',
    movie_title: 'Movie',
    start_at: new Date('2099-01-01T12:00:00Z'),
    status: options.status,
    total_amount: 100000,
    idempotency_key: randomUUID(),
    request_hash: requestHash,
    created_at: createdAt,
    updated_at: createdAt,
    expires_at: options.expiresAt,
    confirmed_at: options.confirmedAt ?? null,
    payment_expires_at: options.paymentExpiresAt ?? null,
    paid_at: options.paidAt ?? null,
  });
  await db('order_seats').insert({
    order_id: orderId,
    showtime_id: showtimeId,
    seat_id: seatId,
    layout_id: layoutId,
    seat_label: 'A01',
    seat_type_code: 'STANDARD',
    max_occupancy: 1,
    unit_amount: 100000,
    released_at: options.releasedAt ?? null,
  });
  return orderId;
}

describe('Screening seat inventory & seat status routes (integration)', () => {
  const admin = makeUserRow();
  let adminToken: string;

  beforeEach(async () => {
    await db('users').insert({ ...admin, role: 'admin' });
    adminToken = await adminBearer(db, admin.id);
  });

  it('GET /catalog/showtimes/:id/seats reads retired layout of screening, handles couple/triple/inactive, expired holds, paymentExpiresAt, and paid after expiry', async () => {
    const fixture = await createScreeningSeatGridFixture(db);
    const now = Date.now();

    // singleSeatId has an expired pending order (uncleaned by worker): must NOT block seat map.
    await insertOrderForSeat(
      fixture.showtimeId,
      fixture.retiredLayoutId,
      fixture.seats.singleSeatId,
      {
        status: 'pending',
        createdAt: new Date(now - 300_000),
        expiresAt: new Date(now - 1_000),
      },
    );

    // coupleSeatId has pending_payment whose paymentExpiresAt passed, but expiresAt is still future: still held.
    await insertOrderForSeat(
      fixture.showtimeId,
      fixture.retiredLayoutId,
      fixture.seats.coupleSeatId,
      {
        status: 'pending_payment',
        createdAt: new Date(now - 300_000),
        confirmedAt: new Date(now - 240_000),
        paymentExpiresAt: new Date(now - 30_000),
        expiresAt: new Date(now + 120_000),
      },
    );

    // tripleSeatId has a paid order whose expiresAt is in the past: still sold.
    await insertOrderForSeat(
      fixture.showtimeId,
      fixture.retiredLayoutId,
      fixture.seats.tripleSeatId,
      {
        status: 'paid',
        createdAt: new Date(now - 600_000),
        confirmedAt: new Date(now - 540_000),
        paymentExpiresAt: new Date(now - 120_000),
        expiresAt: new Date(now - 60_000),
        paidAt: new Date(now - 500_000),
      },
    );

    const res = await request(app)
      .get(`/api/v1/catalog/showtimes/${fixture.showtimeId}/seats`)
      .expect(200);

    expect(res.body.data).toMatchObject({
      showtimeId: fixture.showtimeId,
      layoutId: fixture.retiredLayoutId,
      version: 1,
      gridRows: 5,
      gridCols: 8,
      capacity: 7, // single(1) + couple(2) + triple(3) + inactive(1); physical capacity includes inactive seats
    });

    const byId = new Map(
      (res.body.data.seats as Array<Record<string, unknown>>).map((s) => [s.id, s]),
    );
    expect(byId.get(fixture.seats.singleSeatId)).toMatchObject({
      width: 1,
      maxOccupancy: 1,
      availability: 'available',
    });
    expect(byId.get(fixture.seats.coupleSeatId)).toMatchObject({
      width: 2,
      maxOccupancy: 2,
      availability: 'held',
    });
    expect(byId.get(fixture.seats.tripleSeatId)).toMatchObject({
      width: 3,
      maxOccupancy: 3,
      availability: 'sold',
    });
    expect(byId.get(fixture.seats.inactiveSeatId)).toMatchObject({
      status: 'inactive',
      availability: 'unavailable',
    });
    expect(JSON.stringify(res.body.data)).not.toContain('private@example.com');
  });

  it('GET /catalog/showtimes/:id/seats returns 404 for hidden screenings and works with #147 order fixture', async () => {
    const { order } = await createOrderFixture(db);
    await db('rooms').update({ status: 'active' });
    await db('movies').update({
      status: 'published',
      duration_minutes: 90,
      release_date: '2026-01-01',
      age_rating: 'T13',
      poster_url: 'https://img.example/p.jpg',
    });
    await db.transaction((trx) => new OrdersRepository(db).create(trx, order));

    const res = await request(app)
      .get(`/api/v1/catalog/showtimes/${order.showtimeId}/seats`)
      .expect(200);
    expect(res.body.data.seats[0]).toMatchObject({
      id: order.seats[0]!.seatId,
      availability: 'held',
    });

    await db('showtimes')
      .where({ id: order.showtimeId })
      .update({ status: 'draft', published_at: null });
    const hidden = await request(app)
      .get(`/api/v1/catalog/showtimes/${order.showtimeId}/seats`)
      .expect(404);
    expect(hidden.body.code).toBe('SEAT.SHOWTIME_NOT_FOUND');
  });

  it('PATCH /seats/:id/status enforces auth, 404, strict body, 409 on active claims, and audits inside transaction', async () => {
    const fixture = await createScreeningSeatGridFixture(db);
    const staff = makeUserRow();
    await db('users').insert({ ...staff, role: 'staff', cinema_id: fixture.cinemaId });
    const staffToken = await userBearer(db, staff.id, 'staff', fixture.cinemaId);

    // 401 unauthenticated
    await request(app)
      .patch(`/api/v1/seats/${fixture.seats.singleSeatId}/status`)
      .send({ status: 'inactive' })
      .expect(401);

    // 403 insufficient role
    await request(app)
      .patch(`/api/v1/seats/${fixture.seats.singleSeatId}/status`)
      .set('authorization', staffToken)
      .send({ status: 'inactive' })
      .expect(403);

    // 404 unknown seat
    const missing = await request(app)
      .patch(`/api/v1/seats/${randomUUID()}/status`)
      .set('authorization', adminToken)
      .send({ status: 'inactive' })
      .expect(404);
    expect(missing.body.code).toBe('SEAT.NOT_FOUND');

    // 400 rejects structural edits via strict body schema
    await request(app)
      .patch(`/api/v1/seats/${fixture.seats.singleSeatId}/status`)
      .set('authorization', adminToken)
      .send({ status: 'inactive', x: 5 })
      .expect(400);

    // Active hold blocks deactivation with 409
    await insertOrderForSeat(
      fixture.showtimeId,
      fixture.retiredLayoutId,
      fixture.seats.coupleSeatId,
      {
        status: 'pending',
        expiresAt: new Date(Date.now() + 120_000),
      },
    );
    const conflict = await request(app)
      .patch(`/api/v1/seats/${fixture.seats.coupleSeatId}/status`)
      .set('authorization', adminToken)
      .send({ status: 'inactive' })
      .expect(409);
    expect(conflict.body.code).toBe('SEAT.IN_USE');

    // Unclaimed seat succeeds and writes audit_logs
    const ok = await request(app)
      .patch(`/api/v1/seats/${fixture.seats.singleSeatId}/status`)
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

  it('PATCH /seats/:id/status rejects activation when an on-sale screening lacks a base price and allows chain fallback or 0 price', async () => {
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
      .patch(`/api/v1/seats/${fixture.seats.tripleSeatId}/status`)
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
      .patch(`/api/v1/seats/${fixture.seats.tripleSeatId}/status`)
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
