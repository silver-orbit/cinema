import type { NewOrder } from '@/modules/orders/model/orders.model';
import { newBookingCode, newGuestSession } from '@/modules/orders/services/order-identity';
import { cancellationPolicySchema, checkoutSchema, ticketAccessSchema } from '@repo/contracts';
import { useTestDb } from '@test/support/database';
import { createOrderFixture, guestCookie, seedCheckout } from '@test/support/factories/orders';
import { makeUserRow } from '@test/support/factories/users';
import { AccessTokenService } from '@/common/auth';
import { testConfig, createTestApp } from '@test/support/helpers';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';

const { db } = useTestDb();
const app = createTestApp({ db });
const path = (id: string) => `/api/v1/orders/${id}`;

let order: NewOrder;
let token: string;

beforeEach(async () => {
  ({ order, token } = await createOrderFixture(db));
});

const asGuest = (id: string, session = token) =>
  request(app).get(path(id)).set('cookie', guestCookie(session));

/** On another seat of the same screening, so it never competes with the guest order. */
async function liveCustomerBearer(userId: string) {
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
  const jwt = await new AccessTokenService(testConfig().auth.jwt).issue({
    userId,
    sessionId,
    role: 'customer',
  });
  return `Bearer ${jwt}`;
}

async function customerOrder() {
  const user = makeUserRow();
  await db('users').insert({ ...user, role: 'customer' });
  const [seat] = order.seats;
  const seatId = randomUUID();
  await db('seats').insert({
    id: seatId,
    layout_id: seat!.layoutId,
    seat_type_code: seat!.seatTypeCode,
    row_label: 'B',
    column_number: 1,
    x: 0,
    y: 1,
  });
  const id = await seedCheckout(
    db,
    {
      ...order,
      seats: [{ ...seat!, seatId, seatLabel: 'B1' }],
      userId: user.id,
      guestSessionHash: null,
      bookingCode: newBookingCode(),
      idempotencyKey: randomUUID(),
    } as NewOrder,
    'pending',
  );
  return { id, authorization: await liveCustomerBearer(user.id) };
}

/** Moves the order back in time; offsets are seconds from now, created 11 minutes ago. */
async function backdate(id: string, fields: Record<string, number>, status?: string) {
  const at = (seconds: number) => db.raw(`now() + make_interval(secs => ${seconds})`);
  await db('orders')
    .where({ id })
    .update({
      ...(status && { status }),
      created_at: at(-660),
      ...Object.fromEntries(
        Object.entries(fields).map(([column, seconds]) => [column, at(seconds)]),
      ),
    });
}

type OrderRow = { status: string; version: number; updated_at: Date };

async function orderRow(id: string): Promise<OrderRow | undefined> {
  return db('orders').where({ id }).first<OrderRow | undefined>('status', 'version', 'updated_at');
}

describe('GET /orders/:id as a guest', () => {
  it('returns the pending bill with no-store and the same body on reload', async () => {
    const id = await seedCheckout(db, order, 'pending');

    const first = await asGuest(id).expect(200);
    const reload = await asGuest(id).expect(200);

    expect(first.headers['cache-control']).toBe('no-store');
    expect(
      checkoutSchema
        .extend({ ...ticketAccessSchema.shape, cancellationPolicy: cancellationPolicySchema })
        .parse(first.body.data),
    ).toEqual(first.body.data);
    // The fixture screening is far away: 80% of 210,000 VND.
    expect(first.body.data.cancellationPolicy).toMatchObject({
      refundable: true,
      refundPercent: 80,
      refundAmount: 168_000,
    });
    expect(first.body.data).toMatchObject({
      orderId: id,
      bookingCode: order.bookingCode,
      status: 'pending',
      version: 1,
      paymentExpiresAt: null,
      currency: 'VND',
      totalAmount: 210000,
      screening: { showtimeId: order.showtimeId, cinemaName: 'Cinema', movieTitle: 'Movie' },
      items: [
        { kind: 'seat', label: 'A1', seatTypeCode: 'COUPLE', maxOccupancy: 2, lineAmount: 150000 },
        { kind: 'concession', label: 'Cola', quantity: 2, unitAmount: 30000, lineAmount: 60000 },
      ],
    });
    expect(reload.body.data).toEqual(first.body.data);
  });

  it('never returns contact details, owner hashes or the retry key', async () => {
    const id = await seedCheckout(db, order, 'pending');
    const res = await asGuest(id).expect(200);
    const text = JSON.stringify(res.body);

    for (const secret of [
      order.contactEmail,
      order.contactName,
      order.guestSessionHash!,
      order.requestHash,
      order.idempotencyKey,
      token,
    ]) {
      expect(text).not.toContain(secret);
    }
  });

  it('shows the refund terms saved on the order, not the current policy', async () => {
    const id = await seedCheckout(db, order, 'pending');
    await db('orders')
      .where({ id })
      .update({ cancellation_tiers: JSON.stringify([{ hours: 48, percent: 50 }]) });

    const res = await asGuest(id).expect(200);

    expect(res.body.data.cancellationPolicy).toEqual({
      refundable: true,
      deadline: '2098-12-30T12:00:00.000Z',
      refundPercent: 50,
      refundAmount: 105_000,
    });
  });

  it('keeps the saved amounts after catalog prices change', async () => {
    const id = await seedCheckout(db, order, 'pending');
    await db('concessions').update({ price: 99000 });
    await db('cinema_concessions').update({ price_override: 88000 });

    const res = await asGuest(id).expect(200);
    expect(res.body.data.totalAmount).toBe(210000);
    expect(res.body.data.items[1]).toMatchObject({ unitAmount: 30000, lineAmount: 60000 });
  });
});

describe('who can read', () => {
  it('answers the same 404 for another guest, no session, a malformed cookie and an unknown id', async () => {
    const id = await seedCheckout(db, order, 'pending');
    const answers = await Promise.all([
      asGuest(id, newGuestSession()),
      request(app).get(path(id)),
      asGuest(id, 'not-a-session-token'),
      asGuest(randomUUID()),
    ]);

    for (const res of answers) {
      expect(res.status).toBe(404);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.body).toMatchObject({ code: 'ORDER.NOT_FOUND', message: 'Order not found' });
    }
  });

  it('lets a customer read their order with the access token only', async () => {
    const { id, authorization } = await customerOrder();

    const res = await request(app).get(path(id)).set('authorization', authorization).expect(200);
    expect(res.body.data.orderId).toBe(id);
    await request(app)
      .get(path(id) + '/tickets')
      .set('authorization', authorization)
      .expect(200);
    await db('auth_sessions').delete();
    await request(app)
      .get(path(id) + '/tickets')
      .set('authorization', authorization)
      .expect(401);
  });

  it('blocks IDOR between customers and guests in both directions', async () => {
    const guestId = await seedCheckout(db, order, 'pending');
    const { id: customerId, authorization } = await customerOrder();
    const stranger = makeUserRow();
    await db('users').insert({ ...stranger, role: 'customer' });

    // A signed-in customer is never treated as the guest, even with the guest cookie.
    await request(app)
      .get(path(guestId))
      .set('authorization', authorization)
      .set('cookie', guestCookie(token))
      .expect(404);
    await asGuest(customerId).expect(404);
    await request(app)
      .get(path(customerId))
      .set('authorization', await liveCustomerBearer(stranger.id))
      .expect(404);
  });

  it('ignores owner hints in the query string', async () => {
    const { id } = await customerOrder();
    const res = await request(app)
      .get(`${path(id)}?userId=anything&guestSessionHash=anything`)
      .expect(404);
    expect(res.body.code).toBe('ORDER.NOT_FOUND');
  });

  it('rejects a malformed id with 400 and an invalid access token with 401', async () => {
    await asGuest('not-a-uuid').expect(400);
    await request(app).get(path(randomUUID())).set('authorization', 'Bearer nope').expect(401);
  });
});

describe('effective status', () => {
  it('reads a lapsed pending order as expired before cleanup, without writing', async () => {
    const id = await seedCheckout(db, order, 'pending');
    await backdate(id, { expires_at: -1 });
    const before = await orderRow(id);

    const res = await asGuest(id).expect(200);

    expect(res.body.data.status).toBe('expired');
    expect(await orderRow(id)).toEqual(before);
    expect(before?.status).toBe('pending');
    const held = await db('order_seats').where({ order_id: id }).whereNull('released_at');
    expect(held).toHaveLength(1);
  });

  it('reads an order expired by cleanup as expired', async () => {
    const id = await seedCheckout(db, order, 'expired');
    const res = await asGuest(id).expect(200);
    expect(res.body.data).toMatchObject({ status: 'expired', version: 2 });
  });

  it('keeps pending until the deadline', async () => {
    const id = await seedCheckout(db, order, 'pending');
    await db('orders')
      .where({ id })
      .update({ expires_at: db.raw("now() + interval '30 seconds'") });
    expect((await asGuest(id).expect(200)).body.data.status).toBe('pending');
  });

  it('shows pending_payment with both deadlines during the reconciliation minute', async () => {
    const id = await seedCheckout(db, order, 'pending');
    await backdate(
      id,
      { confirmed_at: -300, payment_expires_at: -10, expires_at: 50 },
      'pending_payment',
    );

    const res = await asGuest(id).expect(200);

    expect(res.body.data.status).toBe('pending_payment');
    expect(new Date(res.body.data.paymentExpiresAt).getTime()).toBeLessThan(Date.now());
    expect(new Date(res.body.data.expiresAt).getTime()).toBeGreaterThan(Date.now());
  });

  it('keeps a paid order paid after its deadline', async () => {
    const id = await seedCheckout(db, order, 'pending');
    await backdate(
      id,
      { confirmed_at: -600, payment_expires_at: -300, expires_at: -240, paid_at: -360 },
      'paid',
    );

    expect((await asGuest(id).expect(200)).body.data.status).toBe('paid');
  });
});
