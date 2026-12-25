import { OrderClaimsReader } from '@/modules/orders/model/order-claims.reader';
import { OrderSelectionService } from '@/modules/orders/services/order-selection.service';
import type { Knex } from 'knex';
import { AccessTokenService } from '@/common/auth';
import * as identity from '@/modules/orders/services/order-identity';
import { newGuestSession } from '@/modules/orders/services/order-identity';
import { SchedulePricingReader } from '@/modules/pricing/services/schedule-pricing.reader';
import { orderReceiptSchema } from '@repo/contracts';
import { useTestDb } from '@test/support/database';
import { makeCinemaRow } from '@test/support/factories/cinemas';
import { createOrderFixture, guestCookie } from '@test/support/factories/orders';
import { makeUserRow } from '@test/support/factories/users';
import { adminBearer, createTestApp, testConfig } from '@test/support/helpers';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeEach, expect, it, vi } from 'vitest';

const { db } = useTestDb();
const origin = 'https://web.example';
const path = '/api/v1/orders';
let app: ReturnType<typeof createTestApp>;
let fixture: Awaited<ReturnType<typeof createOrderFixture>>;

beforeEach(async () => {
  app = createTestApp({ db, env: { CORS_ORIGINS: origin } });
  fixture = await createOrderFixture(db);
  await db('rooms').update({ status: 'active' });
  await db('movies').update({
    status: 'published',
    duration_minutes: 90,
    release_date: '2026-01-01',
    poster_url: 'https://example.com/a',
    age_rating: 'P',
  });
  const id = randomUUID();
  await db('price_lists').insert({ id, name: 'Chain', valid_from: '2026-01-01' });
  await db('seat_prices').insert({ price_list_id: id, seat_type_code: 'COUPLE', amount: 150000 });
});
function post(key: string = randomUUID(), token = fixture.token) {
  return request(app)
    .post(path)
    .set('Origin', origin)
    .set('Idempotency-Key', key)
    .set('Cookie', guestCookie(token));
}
function create(key?: string, token?: string) {
  return post(key, token).send(fixture.input);
}

it('initializes an HttpOnly guest session before the first write and preserves it across reloads', async () => {
  const url = path + '/guest-session';
  await request(app).post(url).expect(403);
  const session = await request(app).post(url).set('Origin', origin).expect(204);
  const cookie = String(session.headers['set-cookie']);
  expect(cookie).toMatch(/^guest_session=[\w-]{43};/);
  for (const option of [
    'HttpOnly',
    'Secure',
    'SameSite=Lax',
    'Path=/api/v1/orders',
    'Max-Age=86400',
  ])
    expect(cookie).toContain(option);
  const token = cookie.split(';')[0]!.split('=')[1]!;
  const second = await request(app)
    .post(url)
    .set('Origin', origin)
    .set('cookie', guestCookie(token))
    .expect(204);
  expect(second.headers['set-cookie']).toBeUndefined();
  expect(await db('orders')).toHaveLength(0);
  const key = randomUUID();
  const first = await create(key, token).expect(201);
  expect(first.headers['cache-control']).toBe('no-store');
  const receipt = orderReceiptSchema.parse(first.body.data);
  expect(receipt).toMatchObject({ status: 'pending', version: 1, totalAmount: 210000 });
  const retry = await create(key, token).expect(201);
  expect(retry.body.data).toEqual(receipt);
  const checkout = await request(app)
    .get(path + '/' + receipt.orderId)
    .set('Cookie', guestCookie(token))
    .expect(200);
  expect(checkout.body.data).toMatchObject({
    ...receipt,
    items: [
      { label: 'A1', unitAmount: 150000 },
      { label: 'Cola', quantity: 2 },
    ],
  });
  expect(await db('orders').first('guest_session_hash')).not.toEqual({ guest_session_hash: token });
});

it('saves the cinema and the current refund terms with the order', async () => {
  await create().expect(201);
  expect(await db('orders').first('cinema_id', 'cancellation_tiers')).toEqual({
    cinema_id: fixture.order.cinemaId,
    cancellation_tiers: [{ hours: 24, percent: 80 }],
  });
});

it('uses a live customer session over the cookie, rejects staff and revoked credentials', async () => {
  const user = makeUserRow(),
    admin = makeUserRow();
  await db('users').insert([
    { ...user, role: 'customer' },
    { ...admin, role: 'admin' },
  ]);
  const sessionId = randomUUID(),
    later = new Date(Date.now() + 600000);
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
    role: 'customer',
  });
  await post()
    .set('authorization', await adminBearer(db, admin.id))
    .send(fixture.input)
    .expect(403);
  await post()
    .set('authorization', 'Bearer ' + token)
    .send(fixture.input)
    .expect(201);
  expect(await db('orders').first()).toMatchObject({ user_id: user.id, guest_session_hash: null });
  await db('auth_sessions').where({ id: sessionId }).delete();
  await post()
    .set('authorization', 'Bearer ' + token)
    .send(fixture.input)
    .expect(401);
});

it('requires origin, identity and a valid key and rejects client price and 21 portions', async () => {
  await post().unset('Origin').send(fixture.input).expect(403);
  await post().unset('Cookie').send(fixture.input).expect(401);
  await post().unset('Idempotency-Key').send(fixture.input).expect(400);
  await post('bad').send(fixture.input).expect(400);
  await post()
    .send({ ...fixture.input, totalAmount: 1 })
    .expect(400);
  await post()
    .send({ ...fixture.input, concessions: [{ ...fixture.input.concessions[0], quantity: 21 }] })
    .expect(400);
  expect(await db('orders')).toHaveLength(0);
});

it('serializes duplicate submits and distinguishes a changed payload and a new key', async () => {
  const key = randomUUID();
  const [a, b] = await Promise.all([create(key).expect(201), create(key).expect(201)]);
  expect(a.body.data).toEqual(b.body.data);
  const receipt = orderReceiptSchema.parse(a.body.data);
  const conflict = await post(key)
    .send({ ...fixture.input, concessions: [] })
    .expect(409);
  expect(conflict.body.code).toBe('ORDER.IDEMPOTENCY_CONFLICT');
  const open = await create().expect(409);
  expect(open.body).toMatchObject({
    code: 'ORDER.ALREADY_OPEN',
    errors: [{ resourceId: receipt.orderId }],
  });
  expect(await db('orders')).toHaveLength(1);
});

it('serializes cancellation and booking on the same screening', async () => {
  const admin = makeUserRow();
  await db('users').insert({ ...admin, role: 'admin' });
  const auth = await adminBearer(db, admin.id);
  const cancel = request(app)
    .post('/api/v1/admin/showtimes/' + fixture.order.showtimeId + '/cancel')
    .set('authorization', auth)
    .send({ reason: 'Projector failure' });
  const [booking, cancellation] = await Promise.all([create(), cancel]);
  if (booking.status === 201) {
    expect(cancellation.body.code).toBe('SHOWTIME.HAS_BOOKINGS');
    expect(await db('showtimes').pluck('status')).toEqual(['published']);
  } else {
    expect(booking.body.code).toBe('SHOWTIME.NOT_FOUND');
    expect(cancellation.status).toBe(200);
    expect(await db('orders')).toHaveLength(0);
  }
});

it('admits only one guest for the same seat, without leaking the winning order', async () => {
  const responses = await Promise.all([create(), create(randomUUID(), newGuestSession())]);
  expect(responses.map((res) => res.status).sort()).toEqual([201, 409]);
  const rejected = responses.find((r) => r.status === 409)!;
  expect(rejected.body).toMatchObject({
    code: 'ORDER.SEAT_UNAVAILABLE',
    errors: [{ resourceId: fixture.input.seatIds[0] }],
  });
  expect(await db('orders')).toHaveLength(1);
});

it('reclaims expired seats without waiting for cleanup and snapshots a zero override', async () => {
  const key = randomUUID();
  const old = await create(key).expect(201);
  await db('orders').update({
    created_at: db.raw("now()-interval '10 minutes'"),
    expires_at: db.raw("now()-interval '1 minute'"),
  });
  await db('cinema_concessions').update({ price_override: 0 });
  const res = await create().expect(201);
  expect(res.body.data.totalAmount).toBe(150000);
  const retry = await create(key).expect(201);
  expect(retry.body.data).toMatchObject({
    orderId: orderReceiptSchema.parse(old.body.data).orderId,
    status: 'expired',
  });
  expect(await db('order_seats').whereNull('released_at').pluck('order_id')).toEqual([
    res.body.data.orderId,
  ]);
  expect(await db('order_seats').whereNotNull('released_at')).toHaveLength(1);
  expect(await db('order_seats').whereNull('released_at')).toHaveLength(1);
});

it('rejects the whole selection for wrong seats, disabled products or an unsupported total', async () => {
  await post()
    .send({ ...fixture.input, seatIds: [...fixture.input.seatIds, randomUUID()] })
    .expect(422);
  await db('cinema_concessions').update({ active: false });
  expect((await create().expect(422)).body.code).toBe('ORDER.CONCESSION_UNAVAILABLE');
  await db('cinema_concessions').update({ active: true, price_override: 1000000000 });
  expect((await create().expect(422)).body.code).toBe('ORDER.INVALID_TOTAL');
  expect(await db('orders')).toHaveLength(0);
  await db('seats').update({ status: 'inactive' });
  expect((await create().expect(422)).body.code).toBe('ORDER.INVALID_SEAT');
});

async function waitForScreeningWaiter(trx: Knex.Transaction) {
  await vi.waitFor(
    async () => {
      const waiting = await trx('pg_catalog.pg_locks')
        .whereRaw("relation='showtimes'::regclass AND pg_backend_pid()=ANY(pg_blocking_pids(pid))")
        .first<{ pid: number }>('pid');
      expect(waiting).toBeDefined();
    },
    { timeout: 3000, interval: 20 },
  );
}

it.each([0, 10])(
  'rechecks online booking with %i minutes left after waiting for the screening lock',
  async (minutes) => {
    const trx = await db.transaction();
    await trx('showtimes').forUpdate().first();
    const response = Promise.resolve(create());
    try {
      await waitForScreeningWaiter(trx);
      await trx('showtimes').update({
        sales_close_at: trx.raw('clock_timestamp() + make_interval(mins => ?)', [minutes]),
      });
      await trx.commit();
    } finally {
      if (!trx.isCompleted()) await trx.rollback();
    }
    expect((await response).body.code).toBe('ORDER.SALES_CLOSED');
    expect(await db('orders')).toHaveLength(0);
  },
);

it('uses the original layout after a replacement, and counts a group seat once', async () => {
  const { layoutId } = fixture.order.seats[0]!;
  const row = await db('room_layouts')
    .where({ id: layoutId })
    .first<{ room_id: string }>('room_id');
  await db('room_layouts').where({ id: layoutId }).update({ status: 'retired' });
  await db('room_layouts').insert({
    room_id: row!.room_id,
    version: 2,
    status: 'published',
    published_at: db.fn.now(),
    grid_rows: 4,
    grid_cols: 4,
  });
  const result = await post()
    .send({ ...fixture.input, concessions: [] })
    .expect(201);
  expect(result.body.data.totalAmount).toBe(150000);
  expect(await db('order_seats').first()).toMatchObject({ layout_id: layoutId, max_occupancy: 2 });
});

it('rejects a cancelled screening, a closed cinema and an offering from another cinema', async () => {
  const other = makeCinemaRow();
  await db('cinemas').insert(other);
  await db('cinema_concessions').update({ cinema_id: other.id });
  expect((await create().expect(422)).body.code).toBe('ORDER.CONCESSION_UNAVAILABLE');
  await db('cinemas').whereNot('id', other.id).update({ status: 'closed' });
  await create().expect(404);
  await db('cinemas').update({ status: 'active' });
  await db('showtimes').update({
    status: 'cancelled',
    cancel_reason: 'maintenance',
    cancelled_at: db.fn.now(),
  });
  await create().expect(404);
  expect(await db('orders')).toHaveLength(0);
});

it('retries a booking-code collision without duplicating order lines', async () => {
  const first = orderReceiptSchema.parse((await create().expect(201)).body.data);
  await db('orders').update({
    created_at: db.raw("now()-interval '10 minutes'"),
    expires_at: db.raw("now()-interval '1 minute'"),
  });
  const codes = vi.spyOn(identity, 'newBookingCode').mockReturnValueOnce(first.bookingCode);
  try {
    const next = orderReceiptSchema.parse((await create().expect(201)).body.data);
    expect(next.bookingCode).not.toBe(first.bookingCode);
    expect(codes).toHaveBeenCalledTimes(2);
    expect(await db('order_seats').whereNull('released_at')).toHaveLength(1);
  } finally {
    codes.mockRestore();
  }
});

it('fails a missing base price and rejects the same seat when an administrator disables it', async () => {
  await db('seat_prices').del();
  expect((await create().expect(422)).body.code).toBe('PRICING.NO_MATCH');
  const trx = await db.transaction();
  await trx('seats').update({ status: 'inactive' });
  const response = Promise.resolve(create());
  try {
    await vi.waitFor(
      async () => {
        const waiting = await trx('pg_catalog.pg_locks')
          .whereRaw("relation='seats'::regclass AND pg_backend_pid()=ANY(pg_blocking_pids(pid))")
          .first<{ pid: number }>('pid');
        expect(waiting).toBeDefined();
      },
      { timeout: 3000, interval: 20 },
    );
    await trx.commit();
  } finally {
    if (!trx.isCompleted()) await trx.rollback();
  }
  expect((await response).body.code).toBe('ORDER.INVALID_SEAT');
  expect(await db('orders')).toHaveLength(0);
});

it('keeps the invalid-total error and rolls back when a quote omits a seat type', async () => {
  const quote = vi
    .spyOn(SchedulePricingReader.prototype, 'quoteForOrder')
    .mockResolvedValueOnce([]);
  try {
    // The pricing port binds quoteForOrder when the app is composed.
    app = createTestApp({ db, env: { CORS_ORIGINS: origin } });
    expect((await create().expect(422)).body.code).toBe('ORDER.INVALID_TOTAL');
    expect(await db('orders').first()).toBeUndefined();
    expect(await db('order_seats').first()).toBeUndefined();
  } finally {
    quote.mockRestore();
  }
});

it('matches the initial request on retry after an edit and stores the new line total', async () => {
  const key = randomUUID();
  const first = orderReceiptSchema.parse((await create(key).expect(201)).body.data);
  const edited = { seatIds: fixture.input.seatIds, concessions: [] };
  await request(app)
    .patch(path + '/' + first.orderId)
    .set('Origin', origin)
    .set('Cookie', guestCookie(fixture.token))
    .send({ ...edited, version: 1 })
    .expect(200);
  const retry = orderReceiptSchema.parse((await create(key).expect(201)).body.data);
  expect(retry).toMatchObject({ orderId: first.orderId, version: 2, totalAmount: 150000 });
  expect(await db('orders').where({ id: first.orderId }).first()).toMatchObject({
    total_amount: 150000,
  });
  expect(await db('order_concessions').where({ order_id: first.orderId })).toHaveLength(0);
  const conflict = await post(key)
    .send({ ...fixture.input, ...edited })
    .expect(409);
  expect(conflict.body.code).toBe('ORDER.IDEMPOTENCY_CONFLICT');
});

async function bulkCancellation() {
  const admin = makeUserRow();
  await db('users').insert({ ...admin, role: 'admin' });
  const auth = await adminBearer(db, admin.id);
  const other = randomUUID();
  const source = await db('showtimes').where({ id: fixture.order.showtimeId }).first();
  delete source.show_date;
  await db('showtimes').insert({
    ...source,
    id: other,
    start_at: '2099-01-02T12:00:00Z',
    end_at: '2099-01-02T13:30:00Z',
    blocked_until: '2099-01-02T13:45:00Z',
    sales_close_at: '2099-01-02T12:00:00Z',
  });
  return () =>
    request(app)
      .post('/api/v1/admin/showtimes/bulk/cancel')
      .set('authorization', auth)
      .send({ ids: [other, fixture.order.showtimeId], reason: 'Maintenance' });
}

it.each(['booking', 'cancel'])(
  'serializes bulk cancellation when %s locks the screening first',
  async (first) => {
    const cancel = await bulkCancellation();
    const { lockScreening } = OrderSelectionService.prototype;
    const { claimsMany } = OrderClaimsReader.prototype;
    const bookingLock = vi.spyOn(OrderSelectionService.prototype, 'lockScreening');
    const claims = vi.spyOn(OrderClaimsReader.prototype, 'claimsMany');
    let competing: Promise<request.Response> | undefined;
    try {
      if (first === 'booking') {
        bookingLock.mockImplementationOnce(async function (this: OrderSelectionService, trx, id) {
          const screening = await lockScreening.call(this, trx, id);
          competing = cancel().then((res) => res);
          await waitForScreeningWaiter(trx);
          return screening;
        });
        await create().expect(201);
        expect(await competing).toMatchObject({
          status: 409,
          body: { errors: [{ field: 'ids.1', code: 'SHOWTIME.HAS_BOOKINGS' }] },
        });
        expect(await db('showtimes').pluck('status')).toEqual(['published', 'published']);
        expect(await db('orders')).toHaveLength(1);
        expect(await db('audit_logs').where({ action: 'showtime.cancel' })).toHaveLength(0);
      } else {
        claims.mockImplementationOnce(async function (this: OrderClaimsReader, trx, ids) {
          competing = create().then((res) => res);
          await waitForScreeningWaiter(trx);
          return claimsMany.call(this, trx, ids);
        });
        await cancel().expect(200);
        expect(await competing).toMatchObject({
          status: 404,
          body: { code: 'SHOWTIME.NOT_FOUND' },
        });
        expect(await db('showtimes').pluck('status')).toEqual(['cancelled', 'cancelled']);
        expect(await db('orders')).toHaveLength(0);
        expect(await db('audit_logs').where({ action: 'showtime.cancel' })).toHaveLength(2);
      }
    } finally {
      bookingLock.mockRestore();
      claims.mockRestore();
      await Promise.allSettled([competing]);
    }
  },
);

it('honors the stored reconciliation deadline without waiting for cleanup and always blocks paid orders', async () => {
  const cancel = await bulkCancellation();
  await create().expect(201);
  await cancel().expect(409);
  await db('orders').update({
    status: 'pending_payment',
    created_at: db.raw("now()-interval '6 minutes'"),
    confirmed_at: db.raw("now()-interval '5 minutes'"),
    payment_expires_at: db.raw("now()-interval '10 seconds'"),
    expires_at: db.raw("now()+interval '50 seconds'"),
  });
  const res = await cancel().expect(409);
  expect(res.body.errors).toMatchObject([
    { resourceId: fixture.order.showtimeId, code: 'SHOWTIME.HAS_BOOKINGS' },
  ]);
  expect(await db('audit_logs').where({ action: 'showtime.cancel' })).toHaveLength(0);
  await db('orders').update({
    expires_at: db.raw("now()-interval '1 second'"),
    status: 'paid',
    paid_at: db.raw("now()-interval '30 seconds'"),
  });
  await cancel().expect(409);
  await db('orders').update({ status: 'pending_payment', paid_at: null });
  await cancel().expect(200);
  expect(await db('audit_logs').where({ action: 'showtime.cancel' })).toHaveLength(2);
});

it('keeps the booking conflict unindexed for single cancel and identifies the sole bulk row', async () => {
  const admin = makeUserRow();
  await db('users').insert({ ...admin, role: 'admin' });
  const auth = await adminBearer(db, admin.id);
  const id = fixture.order.showtimeId;
  const reason = 'Maintenance';
  await create().expect(201);
  const cancel = (target: string) =>
    request(app)
      .post('/api/v1/admin/showtimes/' + target + '/cancel')
      .set('authorization', auth);
  const single = await cancel(id).send({ reason }).expect(409);
  const code = 'SHOWTIME.HAS_BOOKINGS';
  expect(single.body.code).toBe(code);
  expect(single.body.errors).toBeUndefined();
  const batch = await cancel('bulk')
    .send({ ids: [id], reason })
    .expect(409);
  expect(batch.body).toMatchObject({
    code,
    errors: [{ field: 'ids.0', resourceId: id, code, message: single.body.message }],
  });
  expect(await db('showtimes').pluck('status')).toEqual(['published']);
  expect(await db('audit_logs').where({ action: 'showtime.cancel' })).toHaveLength(0);
});

it('caps the combined seat and concession bill at exactly ten million VND', async () => {
  await db('seat_prices').update({ amount: 9_940_001 });
  expect((await create().expect(422)).body.code).toBe('ORDER.INVALID_TOTAL');
  expect(await db('order_seats')).toHaveLength(0);
  await db('seat_prices').update({ amount: 9_940_000 });
  expect((await create().expect(201)).body.data.totalAmount).toBe(10_000_000);
});

it('recovers a lost response after the cutoff but refuses another online order', async () => {
  const key = randomUUID();
  const original = await create(key).expect(201);
  await db('showtimes').update({
    sales_close_at: db.raw("clock_timestamp()+interval '9 minutes'"),
  });
  const retry = await create(key).expect(201);
  expect(retry.body.data).toEqual(original.body.data);
  const late = await create(randomUUID(), newGuestSession()).expect(422);
  expect(late.body.code).toBe('ORDER.SALES_CLOSED');
  expect(await db('orders')).toHaveLength(1);
});

async function seedSingleRow(
  columns: readonly { col: number; x: number; status?: 'active' | 'inactive' }[] = [
    { col: 1, x: 0 },
    { col: 2, x: 1 },
    { col: 3, x: 2 },
    { col: 4, x: 3 },
    { col: 5, x: 4 },
  ],
) {
  await db('seat_types')
    .insert({ code: 'STANDARD', name: 'Standard', width: 1, max_occupancy: 1 })
    .onConflict('code')
    .ignore();
  const list = await db('price_lists').first<{ id: string }>('id');
  await db('seat_prices')
    .insert({ price_list_id: list!.id, seat_type_code: 'STANDARD', amount: 80000 })
    .onConflict(['price_list_id', 'seat_type_code'])
    .ignore();
  const { layoutId } = fixture.order.seats[0]!;
  const ids: string[] = [];
  for (const item of columns) {
    const seatId = randomUUID();
    ids.push(seatId);
    await db('seats').insert({
      id: seatId,
      layout_id: layoutId,
      seat_type_code: 'STANDARD',
      row_label: 'D',
      column_number: item.col,
      x: item.x,
      y: 3,
      status: item.status ?? 'active',
    });
  }
  return ids;
}

it('serializes two concurrent bookings (A1-A2 vs A4-A5) and rejects the second with 422 ORDER.ORPHAN_SEAT', async () => {
  const [d1, d2, d3, d4, d5] = await seedSingleRow();
  const secondGuest = newGuestSession();
  const { lockScreening } = OrderSelectionService.prototype;
  const bookingLock = vi.spyOn(OrderSelectionService.prototype, 'lockScreening');
  let secondRequest: Promise<request.Response> | undefined;
  try {
    bookingLock.mockImplementationOnce(async function (this: OrderSelectionService, trx, id) {
      const screening = await lockScreening.call(this, trx, id);
      secondRequest = post(randomUUID(), secondGuest)
        .send({ ...fixture.input, seatIds: [d4!, d5!], concessions: [] })
        .then((res) => res);
      await waitForScreeningWaiter(trx);
      return screening;
    });

    await post(randomUUID(), fixture.token)
      .send({ ...fixture.input, seatIds: [d1!, d2!], concessions: [] })
      .expect(201);

    const rejected = await secondRequest;
    expect(rejected?.status).toBe(422);
    expect(rejected?.body).toMatchObject({
      code: 'ORDER.ORPHAN_SEAT',
      errors: [{ field: 'seatIds', resourceId: d3 }],
    });
    expect(await db('orders')).toHaveLength(1);
    expect((await db('order_seats').whereNull('released_at').pluck('seat_id')).sort()).toEqual(
      [d1!, d2!].sort(),
    );
  } finally {
    bookingLock.mockRestore();
    await Promise.allSettled([secondRequest]);
  }
});

it('prioritizes 409 seat conflicts over orphan errors and ignores expired holds before cleanup runs', async () => {
  const [d1, d2, d3, d4, d5] = await seedSingleRow();
  // Edge orphan on empty row
  const edge = await post()
    .send({ ...fixture.input, seatIds: [d2!], concessions: [] })
    .expect(422);
  expect(edge.body).toMatchObject({
    code: 'ORDER.ORPHAN_SEAT',
    errors: [{ field: 'seatIds', resourceId: d1 }],
  });
  expect(await db('orders')).toHaveLength(0);

  // Hold D1-D2
  await post()
    .send({ ...fixture.input, seatIds: [d1!, d2!], concessions: [] })
    .expect(201);

  // Competing for D2 while leaving D3/D5 isolated must return 409 ORDER.SEAT_UNAVAILABLE, not 422
  const conflict = await post(randomUUID(), newGuestSession())
    .send({ ...fixture.input, seatIds: [d2!, d4!], concessions: [] })
    .expect(409);
  expect(conflict.body).toMatchObject({
    code: 'ORDER.SEAT_UNAVAILABLE',
    errors: [{ field: 'seatIds', resourceId: d2 }],
  });

  // Once D1-D2 passes expires_at (before cleanup job runs), taking D4-D5 no longer orphans D3
  await db('orders').update({
    created_at: db.raw("clock_timestamp()-interval '10 minutes'"),
    expires_at: db.raw("clock_timestamp()-interval '1 second'"),
  });
  const allowed = await post(randomUUID(), newGuestSession())
    .send({ ...fixture.input, seatIds: [d4!, d5!], concessions: [] })
    .expect(201);
  expect(allowed.body.data.totalAmount).toBe(160000);
  expect(d3).toBeDefined();
});

it('treats aisles and inactive seats as boundaries on create', async () => {
  // D1-D2 | aisle at x=2 | D3-D4 | inactive D5 at x=5 | D6 at x=6
  const [d1, d2, d3, d4, , d6] = await seedSingleRow([
    { col: 1, x: 0 },
    { col: 2, x: 1 },
    { col: 3, x: 3 },
    { col: 4, x: 4 },
    { col: 5, x: 5, status: 'inactive' },
    { col: 6, x: 6 },
  ]);
  // Filling D1-D2 across from the aisle and leaving pre-isolated D6 untouched succeeds
  await post()
    .send({ ...fixture.input, seatIds: [d1!, d2!], concessions: [] })
    .expect(201);
  // Selecting D4 leaves D3 isolated between the aisle and D4
  const acrossAisle = await post(randomUUID(), newGuestSession())
    .send({ ...fixture.input, seatIds: [d4!], concessions: [] })
    .expect(422);
  expect(acrossAisle.body).toMatchObject({
    code: 'ORDER.ORPHAN_SEAT',
    errors: [{ field: 'seatIds', resourceId: d3 }],
  });
  // D3-D4 together succeeds without flagging pre-isolated D6
  await post(randomUUID(), newGuestSession())
    .send({ ...fixture.input, seatIds: [d3!, d4!], concessions: [] })
    .expect(201);
  expect(d6).toBeDefined();
});
