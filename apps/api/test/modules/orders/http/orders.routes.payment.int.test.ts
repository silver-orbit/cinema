import { OrdersRepository } from '@/modules/orders/model/orders.repository';
import { AccessTokenService } from '@/common/auth';
import type { NewOrder } from '@/modules/orders/model/orders.model';
import { priceBill } from '@/modules/orders/services/bill.policy';
import { newBookingCode, newGuestSession } from '@/modules/orders/services/order-identity';
import { orderPaymentSchema } from '@repo/contracts';
import { signPaymentEvent, type PaymentCancelOutcome, type PaymentEvent } from '@repo/backend';
import { useTestDb } from '@test/support/database';
import { createOrderFixture, guestCookie, seedCheckout } from '@test/support/factories/orders';
import { makeUserRow } from '@test/support/factories/users';
import { createTestApp, testConfig } from '@test/support/helpers';
import express from 'express';
import type { Knex } from 'knex';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const { db } = useTestDb();
const origin = 'https://web.example';
const callbackKey = 'k'.repeat(36);
const callbackSecret = 's'.repeat(36);
const paymentPath = (id: string) => `/api/v1/orders/${id}/payment`;

type RecordedPaymentCall = {
  orderId: string;
  amount: number;
  expiresAt: string;
};

let paymentBaseUrl: string;
let paymentServer: ReturnType<typeof createServer>;
let recordedCalls: RecordedPaymentCall[] = [];
let recordedCancels: string[] = [];
let nextPaymentError: { status: number; code?: string; hangMs?: number } | undefined;
let cancelHandler:
  ((orderId: string) => Promise<{ status?: number; outcome?: PaymentCancelOutcome }>) | undefined;
const issuedLinks = new Map<string, { paymentId: string; checkoutUrl: string }>();

beforeAll(async () => {
  const mockPayment = express();
  mockPayment.use(express.json());
  mockPayment.post('/api/v1/internal/payments/cancel', async (req, res) => {
    const { orderId } = req.body as { orderId: string };
    recordedCancels.push(orderId);
    const decision = cancelHandler
      ? await cancelHandler(orderId)
      : { outcome: 'cancelled' as const };
    if (decision.status && decision.status !== 200) {
      res.status(decision.status).json({
        success: false,
        code: 'SERVICE_UNAVAILABLE',
        message: 'Simulated cancel failure',
        timestamp: new Date().toISOString(),
      });
      return;
    }
    res.json({
      success: true,
      data: { outcome: decision.outcome ?? 'cancelled' },
      message: 'OK',
      timestamp: new Date().toISOString(),
    });
  });
  mockPayment.post('/api/v1/internal/payments', async (req, res) => {
    const body = req.body as RecordedPaymentCall;
    recordedCalls.push(body);

    if (nextPaymentError) {
      const fault = nextPaymentError;
      nextPaymentError = undefined;
      if (fault.hangMs) {
        await new Promise((resolve) => setTimeout(resolve, fault.hangMs));
        if (res.writableEnded) return;
      }
      res.status(fault.status).json({
        success: false,
        code: fault.code ?? 'SERVICE_UNAVAILABLE',
        message: 'Simulated payment error',
        timestamp: new Date().toISOString(),
      });
      return;
    }

    let link = issuedLinks.get(body.orderId);
    if (!link) {
      const paymentId = randomUUID();
      link = {
        paymentId,
        checkoutUrl: `https://pay.payos.vn/web/${paymentId.replaceAll('-', '')}`,
      };
      issuedLinks.set(body.orderId, link);
    }

    res.json({
      success: true,
      data: {
        paymentId: link.paymentId,
        status: 'pending',
        checkoutUrl: link.checkoutUrl,
        qr: {
          format: 'url',
          data: link.checkoutUrl,
          bankBin: null,
          accountNumber: null,
          accountName: null,
          transferNote: null,
        },
      },
      message: 'OK',
      timestamp: new Date().toISOString(),
    });
  });

  paymentServer = createServer(mockPayment);
  paymentServer.listen(0, '127.0.0.1');
  await once(paymentServer, 'listening');
  const { port } = paymentServer.address() as AddressInfo;
  paymentBaseUrl = `http://127.0.0.1:${port}/api/v1`;
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => {
    paymentServer.close((err) => (err ? reject(err) : resolve()));
  });
});

let app: ReturnType<typeof createTestApp>;
let order: NewOrder;
let token: string;
let priceListId: string;

beforeEach(async () => {
  recordedCalls = [];
  recordedCancels = [];
  nextPaymentError = undefined;
  cancelHandler = undefined;
  issuedLinks.clear();

  app = createTestApp({
    db,
    env: {
      CORS_ORIGINS: origin,
      PAYMENT_URL: paymentBaseUrl,
      PAYMENT_TIMEOUT_MS: '100',
      PAYMENT_QR_ENABLED: 'true',
      PAYMENT_CALLBACK_KEY: callbackKey,
      PAYMENT_CALLBACK_SECRET: callbackSecret,
    },
  });

  ({ order, token } = await createOrderFixture(db));
  await db('rooms').update({ status: 'active' });
  await db('movies').update({
    status: 'published',
    duration_minutes: 90,
    release_date: '2026-01-01',
    poster_url: 'https://example.com/a',
    age_rating: 'P',
  });
  priceListId = randomUUID();
  await db('price_lists').insert({ id: priceListId, name: 'Chain', valid_from: '2026-01-01' });
  await db('seat_prices').insert({
    price_list_id: priceListId,
    seat_type_code: 'COUPLE',
    amount: 150000,
  });
});

function postAsGuest(id: string, body: Record<string, unknown> = { version: 1 }, session = token) {
  return request(app)
    .post(paymentPath(id))
    .set('Origin', origin)
    .set('Cookie', guestCookie(session))
    .send(body);
}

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

async function seedCustomerOrder() {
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
  return { id, userId: user.id, authorization: await liveCustomerBearer(user.id) };
}

describe('POST /orders/:id/payment', () => {
  it('enforces allowed Origin and strict body whitelist (rejects client amount or URLs)', async () => {
    const id = await seedCheckout(db, order, 'pending');

    await request(app)
      .post(paymentPath(id))
      .set('Cookie', guestCookie(token))
      .send({ version: 1 })
      .expect(403);

    for (const badBody of [
      {},
      { version: 0 },
      { version: 1, amount: 1000 },
      { version: 1, returnUrl: 'https://evil.example' },
    ]) {
      const res = await postAsGuest(id, badBody).expect(400);
      expect(res.body.code).toBe('VALIDATION');
    }
  });

  it('separates checkout, provider and seat deadlines when confirming a new order', async () => {
    const id = await seedCheckout(db, order, 'pending');

    const res = await postAsGuest(id, { version: 1 }).expect(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const data = orderPaymentSchema.parse(res.body.data);
    expect(data.qr).toEqual({
      format: 'url',
      data: data.checkoutUrl,
      bankBin: null,
      accountNumber: null,
      accountName: null,
      transferNote: null,
    });

    const row = await db('orders').where({ id }).first<{
      status: string;
      version: number;
      total_amount: number;
      confirmed_at: Date;
      payment_expires_at: Date;
      expires_at: Date;
    }>('status', 'version', 'total_amount', 'confirmed_at', 'payment_expires_at', 'expires_at');

    expect(row).toBeDefined();
    expect(row!.status).toBe('pending_payment');
    expect(row!.version).toBe(2);
    expect(row!.confirmed_at).not.toBeNull();
    expect(row!.payment_expires_at.toISOString()).toBe(data.paymentExpiresAt);
    expect(row!.payment_expires_at.getTime() - row!.confirmed_at.getTime()).toBe(300_000);
    expect(row!.expires_at.getTime() - row!.payment_expires_at.getTime()).toBe(120_000);

    expect(recordedCalls).toEqual([
      {
        orderId: id,
        amount: 210_000,
        expiresAt: row!.payment_expires_at.toISOString(),
        providerExpiresAt: new Date(row!.confirmed_at.getTime() + 360_000).toISOString(),
      },
    ]);
  });

  it('handles two concurrent confirmations atomically and returns the same link and deadline', async () => {
    const id = await seedCheckout(db, order, 'pending');

    const [first, second] = await Promise.all([
      postAsGuest(id, { version: 1 }),
      postAsGuest(id, { version: 1 }),
    ]);

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(second.body.data).toEqual(first.body.data);

    const row = await db('orders')
      .where({ id })
      .first<{ status: string; version: number }>('status', 'version');
    expect(row).toEqual({ status: 'pending_payment', version: 2 });
  });

  it('reuses the committed payment window on retry after a gateway timeout without extending deadlines', async () => {
    const id = await seedCheckout(db, order, 'pending');
    nextPaymentError = { status: 504, hangMs: 200 };

    await postAsGuest(id, { version: 1 }).expect(504);

    const beforeRetry = await db('orders')
      .where({ id })
      .first<{ status: string; version: number; payment_expires_at: Date; expires_at: Date }>(
        'status',
        'version',
        'payment_expires_at',
        'expires_at',
      );
    expect(beforeRetry?.status).toBe('pending_payment');
    expect(beforeRetry?.version).toBe(2);

    // Retry with the old pending version (lost response) and with the confirmed version.
    const retryOld = await postAsGuest(id, { version: 1 }).expect(200);
    const retryCurrent = await postAsGuest(id, { version: 2 }).expect(200);

    expect(retryOld.body.data).toEqual(retryCurrent.body.data);
    expect(retryOld.body.data.paymentExpiresAt).toBe(beforeRetry!.payment_expires_at.toISOString());

    const afterRetry = await db('orders')
      .where({ id })
      .first<{ version: number; payment_expires_at: Date; expires_at: Date }>(
        'version',
        'payment_expires_at',
        'expires_at',
      );
    expect(afterRetry).toEqual({
      version: 2,
      payment_expires_at: beforeRetry!.payment_expires_at,
      expires_at: beforeRetry!.expires_at,
    });
  });

  it('checks expiry in the confirmation UPDATE after a successful quote', async () => {
    const id = await seedCheckout(db, order, 'pending');
    await db('orders')
      .where({ id })
      .update({ expires_at: db.raw("clock_timestamp()+interval '1 second'") });
    const original = OrdersRepository.prototype.confirmPending;
    const write = vi
      .spyOn(OrdersRepository.prototype, 'confirmPending')
      .mockImplementationOnce(async function (this: OrdersRepository<Knex.Transaction>, ...args) {
        await db.raw('SELECT pg_sleep_until(expires_at) FROM orders WHERE id=?', [id]);
        return original.call(this, ...args);
      });
    try {
      const res = await postAsGuest(id).expect(409);
      expect(write).toHaveBeenCalledOnce();
      expect(res.body.code).toBe('ORDER.EXPIRED');
      expect(recordedCalls).toHaveLength(0);
      expect(await db('orders').where({ id }).first()).toMatchObject({
        status: 'pending',
        version: 1,
        confirmed_at: null,
      });
    } finally {
      write.mockRestore();
    }
  });

  it('rejects opening a link during the 1-minute reconciliation window', async () => {
    const id = await seedCheckout(db, order, 'pending');
    await postAsGuest(id, { version: 1 }).expect(200);
    recordedCalls = [];

    // Move payment_expires_at into the past while keeping expires_at 30s in the future.
    await db('orders')
      .where({ id })
      .update({
        created_at: db.raw("now() - interval '6 minutes'"),
        confirmed_at: db.raw("now() - interval '5 minutes 30 seconds'"),
        payment_expires_at: db.raw("now() - interval '30 seconds'"),
        expires_at: db.raw("now() + interval '30 seconds'"),
      });

    const res = await postAsGuest(id, { version: 2 }).expect(409);
    expect(res.body.code).toBe('ORDER.PAYMENT_EXPIRED');
    await db('orders')
      .where({ id })
      .update({ expires_at: db.raw("clock_timestamp()-interval '1 second'") });
    expect((await postAsGuest(id, { version: 1 }).expect(409)).body.code).toBe('ORDER.EXPIRED');
    await db.transaction((trx) =>
      new OrdersRepository(db).with(trx).expireForShowtime(order.showtimeId),
    );
    expect((await postAsGuest(id, { version: 1 }).expect(409)).body.code).toBe('ORDER.EXPIRED');
    expect(recordedCalls).toHaveLength(0);
  });

  it('allows only one transition when cancel and confirm race on the same version', async () => {
    const id = await seedCheckout(db, order, 'pending');
    const [confirmed, cancelled] = await Promise.all([
      postAsGuest(id, { version: 1 }),
      request(app)
        .delete('/api/v1/orders/' + id + '?version=1')
        .set('Origin', origin)
        .set('Cookie', guestCookie(token)),
    ]);
    expect([confirmed.status, cancelled.status]).toEqual(
      confirmed.status === 200 ? [200, 409] : [409, 204],
    );
    expect(recordedCalls).toHaveLength(confirmed.status === 200 ? 1 : 0);
    expect(await db('order_seats').whereNull('released_at')).toHaveLength(
      confirmed.status === 200 ? 1 : 0,
    );
  });

  it('rejects competing edits and server price changes with 409 before charging', async () => {
    const editedId = await seedCheckout(db, order, 'pending');
    const original = await db('orders').where({ id: editedId }).first<{ expires_at: Date }>();
    await db('orders').where({ id: editedId }).update({ version: 2 });

    const stale = await postAsGuest(editedId, { version: 1 }).expect(409);
    expect(stale.body.code).toBe('ORDER.VERSION_CONFLICT');

    // Update concession price in catalog so server quote differs from the saved pending bill.
    await db('concessions').update({ price: 50_000 });
    const priceChanged = await postAsGuest(editedId, { version: 2 }).expect(409);
    expect(priceChanged.body.code).toBe('ORDER.PRICE_CHANGED');
    expect(await db('orders').where({ id: editedId }).first()).toMatchObject({
      version: 3,
      status: 'pending',
      total_amount: 250000,
      expires_at: original!.expires_at,
    });
    expect(recordedCalls).toHaveLength(0);
  });

  it('rejects 0 VND orders with 422 ORDER.INVALID_TOTAL without transitioning status', async () => {
    await db('seat_prices').where({ price_list_id: priceListId }).update({ amount: 0 });
    const freeOrder: NewOrder = {
      ...order,
      bookingCode: newBookingCode(),
      idempotencyKey: randomUUID(),
      ...priceBill({ seats: [{ ...order.seats[0]!, unitAmount: 0 }], concessions: [] }),
    };
    const id = await seedCheckout(db, freeOrder, 'pending');

    const res = await postAsGuest(id, { version: 1 }).expect(422);
    expect(res.body.code).toBe('ORDER.INVALID_TOTAL');

    const row = await db('orders')
      .where({ id })
      .first<{ status: string; version: number }>('status', 'version');
    expect(row).toEqual({ status: 'pending', version: 1 });
    expect(recordedCalls).toHaveLength(0);
  });

  it('returns 404 ORDER.NOT_FOUND for IDOR across guests, missing/malformed sessions, and customers', async () => {
    const guestOrderId = await seedCheckout(db, order, 'pending');
    const { id: customerOrderId, authorization } = await seedCustomerOrder();

    const stranger = makeUserRow();
    await db('users').insert({ ...stranger, role: 'customer' });
    const strangerAuth = await liveCustomerBearer(stranger.id);

    const attempts = await Promise.all([
      postAsGuest(guestOrderId, { version: 1 }, newGuestSession()),
      request(app).post(paymentPath(guestOrderId)).set('Origin', origin).send({ version: 1 }),
      postAsGuest(guestOrderId, { version: 1 }, 'malformed-cookie'),
      postAsGuest(randomUUID(), { version: 1 }),
      // Signed-in customer cannot confirm guest order even when carrying the guest cookie.
      request(app)
        .post(paymentPath(guestOrderId))
        .set('Origin', origin)
        .set('Authorization', authorization)
        .set('Cookie', guestCookie(token))
        .send({ version: 1 }),
      // Guest cannot confirm customer order.
      postAsGuest(customerOrderId, { version: 1 }),
      // Another customer cannot confirm customer order.
      request(app)
        .post(paymentPath(customerOrderId))
        .set('Origin', origin)
        .set('Authorization', strangerAuth)
        .send({ version: 1 }),
    ]);

    for (const res of attempts) {
      expect(res.status).toBe(404);
      expect(res.body.code).toBe('ORDER.NOT_FOUND');
    }

    // Legitimate customer owner succeeds with Bearer token.
    const ok = await request(app)
      .post(paymentPath(customerOrderId))
      .set('Origin', origin)
      .set('Authorization', authorization)
      .send({ version: 1 })
      .expect(200);
    expect(orderPaymentSchema.parse(ok.body.data)).toBeDefined();
  });
});

it('commits equal-total price changes and charges only after another confirmation', async () => {
  const id = await seedCheckout(db, order, 'pending');
  await db('seat_prices').update({ amount: 130000 });
  await db('concessions').update({ price: 40000 });
  expect((await postAsGuest(id).expect(409)).body.code).toBe('ORDER.PRICE_CHANGED');
  const res = await request(app)
    .get('/api/v1/orders/' + id)
    .set('Cookie', guestCookie(token))
    .expect(200);
  expect(res.body.data).toMatchObject({
    version: 2,
    totalAmount: 210000,
    status: 'pending',
    items: [{ unitAmount: 130000 }, { unitAmount: 40000 }],
  });
  expect(recordedCalls).toHaveLength(0);
  await postAsGuest(id, { version: 2 }).expect(200);
  expect(recordedCalls).toHaveLength(1);
});

it.each(['patch', 'delete'] as const)('serializes %s with payment confirmation', async (method) => {
  const id = await seedCheckout(db, order, 'pending');
  const path = '/api/v1/orders/' + id;
  const mutation =
    method === 'delete'
      ? request(app).delete(path).query({ version: 1 })
      : request(app)
          .patch(path)
          .send({ version: 1, seatIds: [order.seats[0]!.seatId], concessions: [] });
  const [change, pay] = await Promise.all([
    mutation.set('Origin', origin).set('Cookie', guestCookie(token)),
    postAsGuest(id),
  ]);
  const state = await db('orders').where({ id }).first<{ status: string }>('status');
  if (pay.status === 200) {
    expect(change.status).toBe(409);
    expect(state?.status).toBe('pending_payment');
  } else {
    expect(pay.status).toBe(409);
    expect(change.status).toBe(method === 'patch' ? 200 : 204);
    expect(state?.status).toBe(method === 'patch' ? 'pending' : 'cancelled');
    expect(recordedCalls).toHaveLength(0);
  }
});

it('allows a customer to edit and cancel their own order only', async () => {
  const { id, authorization } = await seedCustomerOrder();
  const path = '/api/v1/orders/' + id;
  const body = { version: 1, seatIds: [order.seats[0]!.seatId], concessions: [] };
  await request(app)
    .patch(path)
    .set('Origin', origin)
    .set('Cookie', guestCookie(token))
    .send(body)
    .expect(404);
  await request(app)
    .patch(path)
    .set('Origin', origin)
    .set('Authorization', authorization)
    .send(body)
    .expect(200);
  await request(app)
    .delete(path)
    .query({ version: 2 })
    .set('Origin', origin)
    .set('Authorization', authorization)
    .expect(204);
});

it.each([
  ['PAYMENT.ORDER_EXPIRED', 'ORDER.PAYMENT_EXPIRED'],
  ['PAYMENT.AMOUNT_MISMATCH', 'ORDER.INVALID_STATUS'],
])('maps %s without changing the committed deadline on retry', async (code, expected) => {
  const id = await seedCheckout(db, order, 'pending');
  nextPaymentError = { status: 409, code };
  const conflict = await postAsGuest(id, { version: 1 }).expect(409);
  expect(conflict.body.code).toBe(expected);
  const retry = await postAsGuest(id, { version: 1 }).expect(200);
  expect(recordedCalls).toHaveLength(2);
  expect(recordedCalls[1]).toEqual(recordedCalls[0]);
  expect(retry.body.data.paymentExpiresAt).toBe(recordedCalls[0]!.expiresAt);
});

it('rejects a repriced bill above the cap without calling Payment or replacing the pending bill', async () => {
  const id = await seedCheckout(db, order, 'pending');
  await db('seat_prices').update({ amount: 9_940_001 });
  const before = await db('orders').where({ id }).first<{ id: string }>();
  expect((await postAsGuest(id).expect(422)).body.code).toBe('ORDER.INVALID_TOTAL');
  expect(await db('orders').where({ id }).first()).toEqual(before);
  expect(recordedCalls).toHaveLength(0);
});

it('can retry a previously confirmed order above the new ceiling at its original amount', async () => {
  const id = await seedCheckout(db, order, 'pending');
  await db('orders')
    .where({ id })
    .update({
      status: 'pending_payment',
      version: 2,
      total_amount: 10_000_001,
      confirmed_at: db.raw('clock_timestamp()'),
      payment_expires_at: db.raw("expires_at - interval '1 minute'"),
    });
  await db('order_seats').where({ order_id: id }).update({ unit_amount: 9_940_001 });
  await postAsGuest(id, { version: 2 }).expect(200);
  expect(recordedCalls).toMatchObject([{ orderId: id, amount: 10_000_001 }]);
});

it('lets an existing order confirm after online creation closes, preserving both deadlines on retry', async () => {
  const id = await seedCheckout(db, order, 'pending');
  await db('showtimes').update({
    sales_close_at: db.raw("clock_timestamp()+interval '9 minutes'"),
  });
  await postAsGuest(id).expect(200);
  await postAsGuest(id).expect(200);
  expect(recordedCalls).toHaveLength(2);
  expect(recordedCalls[0]).toEqual(recordedCalls[1]);
  expect(recordedCalls[0]).toHaveProperty('providerExpiresAt');
});

it('preserves legacy pending orders without granting another minute', async () => {
  const id = await seedCheckout(db, order, 'pending');
  await db('orders').where({ id }).update({ timing_policy: 'legacy' });
  await postAsGuest(id).expect(200);
  const row = await db('orders')
    .where({ id })
    .first<{ expires_at: Date; payment_expires_at: Date }>('expires_at', 'payment_expires_at');
  expect(row!.expires_at.getTime() - row!.payment_expires_at.getTime()).toBe(60_000);
  expect(recordedCalls[0]).not.toHaveProperty('providerExpiresAt');
});

describe('DELETE /api/v1/orders/:id during pending_payment', () => {
  function cancelAsGuest(id: string, version: number, session = token) {
    return request(app)
      .delete(`/api/v1/orders/${id}`)
      .query({ version })
      .set('Origin', origin)
      .set('Cookie', guestCookie(session));
  }

  function sendPaymentCallback(event: PaymentEvent) {
    const timestamp = String(Math.floor(Date.now() / 1000));
    const raw = JSON.stringify(event);
    return request(app)
      .post('/api/v1/internal/payment-events')
      .set('content-type', 'application/json')
      .set('x-api-key', callbackKey)
      .set('x-event-id', event.eventId)
      .set('x-timestamp', timestamp)
      .set(
        'x-signature',
        signPaymentEvent(callbackSecret, timestamp, event.eventId, Buffer.from(raw)),
      )
      .send(raw);
  }

  it('cancels pending_payment order, releases seats without deleting rows, and returns 204 on repeat', async () => {
    const id = await seedCheckout(db, order, 'pending');
    await postAsGuest(id, { version: 1 }).expect(200);

    await cancelAsGuest(id, 2).expect(204);
    expect(recordedCancels).toEqual([id]);
    expect(await db('orders').where({ id }).first()).toMatchObject({
      status: 'cancelled',
      version: 3,
    });
    expect(await db('order_seats').where({ order_id: id }).whereNull('released_at')).toHaveLength(
      0,
    );
    expect(await db('order_seats').where({ order_id: id })).toHaveLength(1);

    // Repeating cancellation returns 204 without contacting Payment again.
    await cancelAsGuest(id, 2).expect(204);
    expect(recordedCancels).toEqual([id]);
  });

  it('returns 409 ORDER.ALREADY_PAID when Payment reports paid and 503 ORDER.CANCEL_UNCONFIRMED with Retry-After on unknown/error', async () => {
    const id = await seedCheckout(db, order, 'pending');
    await postAsGuest(id, { version: 1 }).expect(200);

    cancelHandler = async () => ({ outcome: 'unknown' });
    const unconfirmed = await cancelAsGuest(id, 2).expect(503);
    expect(unconfirmed.body.code).toBe('ORDER.CANCEL_UNCONFIRMED');
    expect(unconfirmed.headers['retry-after']).toBe('5');
    expect(await db('orders').where({ id }).first()).toMatchObject({
      status: 'pending_payment',
      version: 2,
    });
    expect(await db('order_seats').where({ order_id: id }).whereNull('released_at')).toHaveLength(
      1,
    );

    cancelHandler = async () => ({ status: 503 });
    const upstreamFailure = await cancelAsGuest(id, 2).expect(503);
    expect(upstreamFailure.body.code).toBe('ORDER.CANCEL_UNCONFIRMED');
    expect(await db('order_seats').where({ order_id: id }).whereNull('released_at')).toHaveLength(
      1,
    );

    cancelHandler = async () => ({ outcome: 'paid' });
    const paid = await cancelAsGuest(id, 2).expect(409);
    expect(paid.body.code).toBe('ORDER.ALREADY_PAID');
    expect(await db('order_seats').where({ order_id: id }).whereNull('released_at')).toHaveLength(
      1,
    );
  });

  it('settles as paid without losing tickets or seats when money arrives while Payment cancel is in flight', async () => {
    const id = await seedCheckout(db, order, 'pending');
    const confirmed = await postAsGuest(id, { version: 1 }).expect(200);

    cancelHandler = async () => {
      // Because Core does not hold a DB lock while awaiting Payment, the payment callback can lock and settle immediately.
      const callbackRes = await sendPaymentCallback({
        eventId: randomUUID(),
        paymentId: confirmed.body.data.paymentId,
        orderId: id,
        currency: 'VND',
        status: 'succeeded',
        amount: order.totalAmount,
        occurredAt: new Date().toISOString(),
      }).expect(200);
      expect(callbackRes.body.data.outcome).toBe('applied');
      return { outcome: 'cancelled' };
    };

    const res = await cancelAsGuest(id, 2).expect(409);
    expect(res.body.code).toBe('ORDER.ALREADY_PAID');
    expect(await db('orders').where({ id }).first()).toMatchObject({ status: 'paid' });
    expect(await db('order_seats').where({ order_id: id }).whereNull('released_at')).toHaveLength(
      1,
    );
    expect(await db('tickets').where({ order_id: id })).toHaveLength(1);
  });

  it('creates a 100% late-payment refund request when money arrives after the order was cancelled', async () => {
    const id = await seedCheckout(db, order, 'pending');
    const confirmed = await postAsGuest(id, { version: 1 }).expect(200);

    await cancelAsGuest(id, 2).expect(204);

    const eventId = randomUUID();
    const callbackRes = await sendPaymentCallback({
      eventId,
      paymentId: confirmed.body.data.paymentId,
      orderId: id,
      currency: 'VND',
      status: 'succeeded',
      amount: order.totalAmount,
      occurredAt: new Date().toISOString(),
    }).expect(200);

    expect(callbackRes.body.data.outcome).toBe('refund_pending');
    expect(await db('orders').where({ id }).first()).toMatchObject({ status: 'cancelled' });
    expect(await db('tickets').where({ order_id: id })).toHaveLength(0);
    expect(await db('refunds').where({ order_id: id }).first()).toMatchObject({
      order_id: id,
      source: 'late_payment',
      payment_event_id: eventId,
      status: 'awaiting_account',
      amount: order.totalAmount,
      percent: 100,
    });
  });
});
