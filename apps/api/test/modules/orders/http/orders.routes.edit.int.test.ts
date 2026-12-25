import { OrderExpirationService } from '@/modules/orders';
import { OrdersRepository } from '@/modules/orders/model/orders.repository';
import { guestOwner, newGuestSession } from '@/modules/orders/services/order-identity';
import { ExpirationScreeningsReader } from '@/modules/showtimes/model/expiration-screenings.reader';
import { ShowtimesRepository } from '@/modules/showtimes/model/showtimes.repository';
import { checkoutSchema } from '@repo/contracts';
import { useTestDb } from '@test/support/database';
import { makeCinemaRow } from '@test/support/factories/cinemas';
import { createOrderFixture, guestCookie, seedCheckout } from '@test/support/factories/orders';
import { createTestApp } from '@test/support/helpers';
import type { Knex } from 'knex';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeEach, expect, it, vi } from 'vitest';

const { db } = useTestDb();
const origin = 'https://web.example';
let app: ReturnType<typeof createTestApp>;
let fixture: Awaited<ReturnType<typeof createOrderFixture>>;
let id: string;
let originalDeadline: string;
let second: string;
const url = () => '/api/v1/orders/' + id;
const patch = (
  version = 1,
  seatIds = [second],
  concessions: typeof fixture.input.concessions = [],
) =>
  request(app)
    .patch(url())
    .set('Origin', origin)
    .set('Cookie', guestCookie(fixture.token))
    .send({ version, seatIds, concessions });
const cancel = (version = 1) =>
  request(app)
    .delete(url())
    .query({ version })
    .set('Origin', origin)
    .set('Cookie', guestCookie(fixture.token));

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
  const list = randomUUID();
  await db('price_lists').insert({ id: list, name: 'Chain', valid_from: '2026-01-01' });
  await db('seat_prices').insert({ price_list_id: list, seat_type_code: 'COUPLE', amount: 150000 });
  second = randomUUID();
  await db('seats').insert({
    id: second,
    layout_id: fixture.order.seats[0]!.layoutId,
    seat_type_code: 'COUPLE',
    row_label: 'B',
    column_number: 1,
    x: 0,
    y: 1,
  });
  id = await seedCheckout(db, fixture.order, 'pending');
  originalDeadline = (await db('orders')
    .where({ id })
    .first<{ expires_at: Date }>())!.expires_at.toISOString();
});
it('prioritizes expired claims even before cleanup for pending payment edits and cancellations', async () => {
  await db('orders')
    .where({ id })
    .update({
      status: 'pending_payment',
      version: 2,
      created_at: db.raw("clock_timestamp()-interval '9 minutes'"),
      confirmed_at: db.raw("clock_timestamp()-interval '7 minutes'"),
      payment_expires_at: db.raw("clock_timestamp()-interval '2 minutes'"),
      expires_at: db.raw("clock_timestamp()-interval '1 minute'"),
    });
  for (const cleanup of [false, true]) {
    if (cleanup)
      await db.transaction((trx) =>
        new OrdersRepository(db).with(trx).expireForShowtime(fixture.order.showtimeId),
      );
    expect((await patch(1).expect(409)).body.code).toBe('ORDER.EXPIRED');
    expect((await cancel(1).expect(409)).body.code).toBe('ORDER.EXPIRED');
  }
});

it('keeps shared seats, drops old ones and preserves the deadline, contact and retry key', async () => {
  const result = await patch(1, [...fixture.input.seatIds, second]).expect(200);
  const bill = checkoutSchema.parse(result.body.data);
  expect(bill).toMatchObject({
    orderId: id,
    totalAmount: 300000,
    version: 2,
    expiresAt: originalDeadline,
  });
  expect(bill.items).toHaveLength(2);
  await patch(2).expect(200);
  await patch(3).expect(200);
  expect(await db('order_seats').pluck('seat_id')).toEqual([second]);
  expect(await db('orders').first()).toMatchObject({
    version: 3,
    contact_email: fixture.order.contactEmail,
    request_hash: fixture.order.requestHash,
  });
});
it('adds a concession and updates its quantity without duplicating the line', async () => {
  const { seatIds, concessions } = fixture.input;
  await patch(1, seatIds).expect(200);
  const added = await patch(2, seatIds, concessions).expect(200);
  expect(checkoutSchema.parse(added.body.data)).toMatchObject({ version: 3, totalAmount: 210000 });
  const changed = await patch(3, seatIds, [{ ...concessions[0]!, quantity: 3 }]).expect(200);
  expect(checkoutSchema.parse(changed.body.data)).toMatchObject({
    version: 4,
    totalAmount: 240000,
  });
  expect(await db('order_concessions').where({ order_id: id }).pluck('quantity')).toEqual([3]);
});

it('rejects a concession sold only at another cinema and preserves the original bill', async () => {
  const other = makeCinemaRow();
  await db('cinemas').insert(other);
  const concessionId = randomUUID();
  await db('concessions').insert({
    id: concessionId,
    type: 'drink',
    code: 'TEA',
    name: 'Tea',
    price: 20000,
  });
  await db('cinema_concessions').insert({ cinema_id: other.id, concession_id: concessionId });
  const res = await patch(1, [second], [{ concessionId, quantity: 1 }]).expect(422);
  expect(res.body.code).toBe('ORDER.CONCESSION_UNAVAILABLE');
  expect(await db('orders').where({ id }).first()).toMatchObject({ version: 1 });
  expect(await db('order_seats').where({ order_id: id }).pluck('seat_id')).toEqual(
    fixture.input.seatIds,
  );
  expect(await db('order_concessions').where({ order_id: id }).pluck('concession_id')).toEqual([
    fixture.input.concessions[0]!.concessionId,
  ]);
});

it('serializes two edits at version 1', async () => {
  const results = await Promise.all([patch(), patch()]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  expect(results.find((r) => r.status === 409)?.body.code).toBe('ORDER.VERSION_CONFLICT');
});
it('keeps the old bill when a requested seat is occupied', async () => {
  const other = await db('orders')
    .insert({
      ...(await db('orders').first<Record<string, unknown>>()),
      cancellation_tiers: JSON.stringify(fixture.order.cancellationTiers),
      id: randomUUID(),
      guest_session_hash: 'a'.repeat(64),
      booking_code: 'OTHER',
      idempotency_key: randomUUID(),
    })
    .returning<{ id: string }[]>('id');
  await db('order_seats').insert({
    ...(await db('order_seats').first<Record<string, unknown>>()),
    order_id: other[0]!.id,
    seat_id: second,
    seat_label: 'B1',
  });
  expect((await patch().expect(409)).body.code).toBe('ORDER.SEAT_UNAVAILABLE');
  expect(await db('order_seats').where({ order_id: id }).pluck('seat_id')).toEqual(
    fixture.input.seatIds,
  );
  expect(await db('order_concessions')).toHaveLength(1);
});
it('requires version, allows a safe cancellation retry and retains history', async () => {
  await request(app)
    .delete(url())
    .set('Origin', origin)
    .set('Cookie', guestCookie(fixture.token))
    .expect(400);
  await patch().expect(200);
  expect((await cancel().expect(409)).body.code).toBe('ORDER.VERSION_CONFLICT');
  await cancel(2).expect(204);
  await cancel(2).expect(204);
  expect(await db('orders').first()).toMatchObject({ status: 'cancelled', version: 3 });
  expect(await db('order_seats').whereNotNull('released_at')).toHaveLength(1);
  await patch(3).expect(409);
});
it('rejects cross-origin requests, another owner, invalid selections and expired orders', async () => {
  await patch().unset('origin').expect(403);
  await cancel().set('Cookie', guestCookie(newGuestSession())).expect(404);
  await patch(1, []).expect(400);
  await db('orders').update({
    created_at: db.raw("now()-interval '10 minutes'"),
    expires_at: db.raw("now()-interval '1 minute'"),
  });
  expect((await patch().expect(409)).body.code).toBe('ORDER.EXPIRED');
  await cancel().expect(409);
});

it('keeps the old selection when an error occurs after seat replacement', async () => {
  const before = await db('order_seats').select();
  await db.raw('ALTER TABLE orders ADD CONSTRAINT test_reject_update CHECK (version = 1)');
  try {
    await patch().expect(422);
    expect(await db('order_seats').select()).toEqual(before);
    expect(await db('order_concessions')).toHaveLength(1);
  } finally {
    await db.raw('ALTER TABLE orders DROP CONSTRAINT test_reject_update');
  }
});

it('changes contact without extending the deadline and never releases a confirmed bill when cancel is unconfirmed', async () => {
  const res = await request(app)
    .patch(url())
    .set('Origin', origin)
    .set('Cookie', guestCookie(fixture.token))
    .send({
      version: 1,
      seatIds: fixture.input.seatIds,
      concessions: fixture.input.concessions,
      contact: { name: 'New Guest', email: 'NEW@example.com' },
    })
    .expect(200);
  expect(res.body.data.expiresAt).toBe(originalDeadline);
  expect(await db('orders').first()).toMatchObject({
    contact_email: 'new@example.com',
    version: 2,
  });
  await db('orders').update({
    status: 'pending_payment',
    confirmed_at: db.fn.now(),
    payment_expires_at: db.raw("now()+interval '2 minutes'"),
  });
  const unconfirmed = await cancel(2).expect(503);
  expect(unconfirmed.body.code).toBe('ORDER.CANCEL_UNCONFIRMED');
  expect(unconfirmed.headers['retry-after']).toBe('5');
  await patch(2).expect(409);
  expect(await db('order_seats').whereNull('released_at')).toHaveLength(1);
});

it('applies separate limits for edits and cancellations', async () => {
  for (let i = 0; i < 5; i++) await patch(99).expect(409);
  await patch().expect(429);
  await cancel().expect(204);
});
it('does not release a paid order after its deadline', async () => {
  await db('orders').update({
    status: 'paid',
    created_at: db.raw("now()-interval '15 minutes'"),
    confirmed_at: db.raw("now()-interval '10 minutes'"),
    payment_expires_at: db.raw("now()-interval '5 minutes'"),
    expires_at: db.raw("now()-interval '4 minutes'"),
    paid_at: db.raw("now()-interval '6 minutes'"),
  });
  await cancel().expect(409);
  await patch().expect(409);
  expect(await db('order_seats').whereNull('released_at')).toHaveLength(1);
});

it('lets only one of two orders switch to the same seat and preserves the other selection', async () => {
  const third = randomUUID();
  await db('seats').insert({
    id: third,
    layout_id: fixture.order.seats[0]!.layoutId,
    seat_type_code: 'COUPLE',
    row_label: 'C',
    column_number: 1,
    x: 0,
    y: 2,
  });
  const token = newGuestSession();
  const other = await seedCheckout(
    db,
    {
      ...fixture.order,
      ...guestOwner(token),
      bookingCode: 'OTHER',
      idempotencyKey: randomUUID(),
      seats: [{ ...fixture.order.seats[0]!, seatId: third, seatLabel: 'C1' }],
    },
    'pending',
  );
  const both = await Promise.all([
    patch(),
    request(app)
      .patch('/api/v1/orders/' + other)
      .set('Origin', origin)
      .set('Cookie', guestCookie(token))
      .send({ version: 1, seatIds: [second], concessions: [] }),
  ]);
  expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
  const loser = both[0].status === 409 ? id : other;
  expect(await db('order_seats').where({ order_id: loser }).pluck('seat_id')).toEqual(
    loser === id ? fixture.input.seatIds : [third],
  );
  expect(await db('order_seats').where({ seat_id: second })).toHaveLength(1);
});

it('rechecks expiration after an edit waits for the worker holding the screening lock', async () => {
  const reader = new ExpirationScreeningsReader();
  const lock = vi.spyOn(ShowtimesRepository.prototype, 'lockById');
  let editing: Promise<request.Response> | undefined;
  const worker = new OrderExpirationService(db, new OrdersRepository(db), {
    async tryLock(trx, showtimeId) {
      if (!(await reader.tryLock(trx, showtimeId))) return false;
      editing = patch().then((res) => res);
      await vi.waitFor(() => expect(lock).toHaveBeenCalledWith(showtimeId));
      // Advance the deadline only after the edit has read the original pending bill.
      await trx('orders')
        .where({ id })
        .update({
          created_at: trx.raw("now()-interval '10 minutes'"),
          expires_at: trx.raw("now()-interval '1 minute'"),
        });
      return true;
    },
  });
  try {
    expect(await worker.expireScreening(fixture.order.showtimeId)).toBe(1);
    const res = await editing;
    expect(res?.status).toBe(409);
    expect(res?.body.code).toBe('ORDER.EXPIRED');
    expect(await db('orders').where({ id }).first()).toMatchObject({
      status: 'expired',
      version: 2,
    });
    expect(await db('order_seats').where({ order_id: id }).whereNull('released_at')).toHaveLength(
      0,
    );
  } finally {
    lock.mockRestore();
    await editing;
  }
});

it('skips expiration while an edit holds the screening lock', async () => {
  const worker = new OrderExpirationService(
    db,
    new OrdersRepository(db),
    new ExpirationScreeningsReader(),
  );
  const original = OrdersRepository.prototype.lockOwnedDetail;
  let expired: number | null | undefined;
  const lock = vi
    .spyOn(OrdersRepository.prototype, 'lockOwnedDetail')
    .mockImplementationOnce(async function (this: OrdersRepository<Knex.Transaction>, ...args) {
      expired = await worker.expireScreening(fixture.order.showtimeId);
      return original.call(this, ...args);
    });
  try {
    await patch().expect(200);
    expect(expired).toBeNull();
    expect(await db('orders').where({ id }).first()).toMatchObject({
      status: 'pending',
      version: 2,
    });
    expect(
      await db('order_seats').where({ order_id: id }).whereNull('released_at').pluck('seat_id'),
    ).toEqual([second]);
  } finally {
    lock.mockRestore();
  }
});

it('keeps the original seats, version and deadline when an edit exceeds the cap', async () => {
  await db('seat_prices').update({ amount: 9_940_001 });
  const result = await patch(1, [second], fixture.input.concessions).expect(422);
  expect(result.body.code).toBe('ORDER.INVALID_TOTAL');
  expect(await db('orders').where({ id }).first()).toMatchObject({
    version: 1,
    total_amount: 210000,
    expires_at: new Date(originalDeadline),
  });
  expect(await db('order_seats').where({ order_id: id }).pluck('seat_id')).toEqual(
    fixture.input.seatIds,
  );
});

async function seedSingleRow() {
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
  const seats: { seatId: string; label: string }[] = [];
  for (let index = 0; index < 5; index++) {
    const seatId = randomUUID();
    const label = `D${index + 1}`;
    seats.push({ seatId, label });
    await db('seats').insert({
      id: seatId,
      layout_id: layoutId,
      seat_type_code: 'STANDARD',
      row_label: 'D',
      column_number: index + 1,
      x: index,
      y: 3,
    });
  }
  return seats;
}

it('rejects an edit that orphans a released or neighbor seat and preserves seats, version and deadline', async () => {
  const row = await seedSingleRow();
  const [d1, d2, d3, d4, d5] = row.map((s) => s.seatId);
  const { layoutId } = fixture.order.seats[0]!;

  // Another guest holds D1
  await seedCheckout(
    db,
    {
      ...fixture.order,
      ...guestOwner(newGuestSession()),
      bookingCode: 'NEIGHBOR1',
      idempotencyKey: randomUUID(),
      totalAmount: 80000,
      concessions: [],
      seats: [
        {
          seatId: d1!,
          layoutId,
          seatLabel: 'D1',
          seatTypeCode: 'STANDARD',
          maxOccupancy: 1,
          unitAmount: 80000,
        },
      ],
    },
    'pending',
  );

  // Move caller's order to D2-D3 (version becomes 2)
  await patch(1, [d2!, d3!], fixture.input.concessions).expect(200);

  // Editing from D2-D3 to D3-D4 orphans both released D2 and remaining D5
  const rejected = await patch(2, [d3!, d4!], []).expect(422);
  expect(rejected.body).toMatchObject({
    code: 'ORDER.ORPHAN_SEAT',
    errors: [
      { field: 'seatIds', resourceId: d2 },
      { field: 'seatIds', resourceId: d5 },
    ],
  });

  // Old seats, concessions, version and deadline must remain completely untouched
  expect(await db('orders').where({ id }).first()).toMatchObject({
    status: 'pending',
    version: 2,
    total_amount: 220000,
    expires_at: new Date(originalDeadline),
  });
  expect(
    (
      await db('order_seats').where({ order_id: id }).whereNull('released_at').pluck('seat_id')
    ).sort(),
  ).toEqual([d2!, d3!].sort());
  expect(await db('order_concessions').where({ order_id: id })).toHaveLength(1);

  // Dropping D3 while keeping D2 leaves D3-D5 contiguous and succeeds without extending deadline
  const valid = await patch(2, [d2!], []).expect(200);
  expect(checkoutSchema.parse(valid.body.data)).toMatchObject({
    version: 3,
    totalAmount: 80000,
    expiresAt: originalDeadline,
  });
});

it('never blocks cancellation when releasing a single seat and ignores the resulting pre-existing gap on edit', async () => {
  const row = await seedSingleRow();
  const [d1, d2, d3, d4, d5] = row.map((s) => s.seatId);
  const { layoutId } = fixture.order.seats[0]!;
  const makeSeatLine = (seatId: string, seatLabel: string) => ({
    seatId,
    layoutId,
    seatLabel,
    seatTypeCode: 'STANDARD',
    maxOccupancy: 1,
    unitAmount: 80000,
  });

  // Caller moves to D1-D2
  await patch(1, [d1!, d2!], []).expect(200);

  // Guest 2 holds D3; Guest 3 holds D4-D5
  const middleToken = newGuestSession();
  const middleId = await seedCheckout(
    db,
    {
      ...fixture.order,
      ...guestOwner(middleToken),
      bookingCode: 'MIDDLE01',
      idempotencyKey: randomUUID(),
      totalAmount: 80000,
      concessions: [],
      seats: [makeSeatLine(d3!, 'D3')],
    },
    'pending',
  );
  await seedCheckout(
    db,
    {
      ...fixture.order,
      ...guestOwner(newGuestSession()),
      bookingCode: 'RIGHT001',
      idempotencyKey: randomUUID(),
      totalAmount: 160000,
      concessions: [],
      seats: [makeSeatLine(d4!, 'D4'), makeSeatLine(d5!, 'D5')],
    },
    'pending',
  );

  // Cancelling D3 leaves a 1-seat gap between D1-D2 and D4-D5, which must succeed
  await request(app)
    .delete('/api/v1/orders/' + middleId)
    .query({ version: 1 })
    .set('Origin', origin)
    .set('Cookie', guestCookie(middleToken))
    .expect(204);

  // Caller can still edit concessions while keeping D1-D2 without being penalized for pre-existing D3
  const edited = await patch(2, [d1!, d2!], fixture.input.concessions).expect(200);
  expect(checkoutSchema.parse(edited.body.data)).toMatchObject({
    version: 3,
    totalAmount: 220000,
    expiresAt: originalDeadline,
  });
});

it('serializes concurrent edits across two orders when together they leave an orphan seat', async () => {
  const row = await seedSingleRow();
  const [d1, d2, d3, d4, d5] = row.map((s) => s.seatId);
  const otherToken = newGuestSession();
  const otherId = await seedCheckout(
    db,
    {
      ...fixture.order,
      ...guestOwner(otherToken),
      bookingCode: 'CONCUR01',
      idempotencyKey: randomUUID(),
      seats: [{ ...fixture.order.seats[0]!, seatId: second, seatLabel: 'B1' }],
    },
    'pending',
  );

  const both = await Promise.all([
    patch(1, [d1!, d2!], []),
    request(app)
      .patch('/api/v1/orders/' + otherId)
      .set('Origin', origin)
      .set('Cookie', guestCookie(otherToken))
      .send({ version: 1, seatIds: [d4!, d5!], concessions: [] }),
  ]);

  expect(both.map((r) => r.status).sort()).toEqual([200, 422]);
  const rejected = both.find((r) => r.status === 422)!;
  expect(rejected.body).toMatchObject({
    code: 'ORDER.ORPHAN_SEAT',
    errors: [{ field: 'seatIds', resourceId: d3 }],
  });

  // The rejected order must keep its original seat and version 1
  const loserId = both[0].status === 422 ? id : otherId;
  const expectedSeat = loserId === id ? fixture.input.seatIds : [second];
  expect(await db('orders').where({ id: loserId }).first()).toMatchObject({ version: 1 });
  expect(
    await db('order_seats').where({ order_id: loserId }).whereNull('released_at').pluck('seat_id'),
  ).toEqual(expectedSeat);
});
