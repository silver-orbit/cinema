import { createDeliveryModule } from '@/modules/delivery';
import { RedisBookingLookupSessions } from '@/modules/orders';
import { BOOKING_LOOKUP_COOKIE } from '@/modules/orders/http/booking-lookup.dto';
import { OrdersRepository } from '@/modules/orders/model/orders.repository';
import { TicketHoldersReader } from '@/modules/orders/model/ticket-holders.reader';
import { OrderTicketsService } from '@/modules/orders/services/order-tickets.service';
import { RESEND_LIMIT } from '@/modules/orders/services/ticket-resend.service';
import { createTicketsModule } from '@/modules/tickets';
import { createLogger } from '@repo/backend';
import { createRedis } from '@repo/backend/redis';
import { ticketEmailReceiptSchema } from '@repo/contracts';
import { useTestDb } from '@test/support/database';
import {
  createHistoryFixture,
  type HistoryFixture,
  type HistoryOwner,
} from '@test/support/factories/history';
import { lookupGrantKey } from '@test/support/factories/lookup';
import { guestCookie } from '@test/support/factories/orders';
import { createTestApp, TEST_REDIS_URL, testEnv } from '@test/support/helpers';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const ORIGIN = 'http://localhost:5173';

const { db } = useTestDb();
const logger = createLogger(testEnv(), 'test');
const redis = createRedis({ REDIS_URL: TEST_REDIS_URL }, logger);
const sessions = new RedisBookingLookupSessions(redis);
const grants: string[] = [];
let h: HistoryFixture;
let app: ReturnType<typeof createTestApp>;

beforeAll(async () => {
  await redis.connect();
});

beforeEach(async () => {
  h = await createHistoryFixture(db);
  // A fresh app per test, so in-memory rate limits never carry over.
  app = createTestApp({ db, redis });
});

afterEach(async () => {
  if (grants.length) await redis.del(grants);
  grants.length = 0;
});

afterAll(async () => {
  if (redis.isReady) await redis.close();
});

const guestOwner = (): HistoryOwner => ({
  guestSessionHash: randomUUID().replace(/-/g, '').repeat(2),
});
const newEmail = () => `guest-${randomUUID()}@example.com`;

function resend(orderId: string, opts: { auth?: string; cookie?: string; key?: string } = {}) {
  const req = request(app)
    .post(`/api/v1/orders/${orderId}/tickets/resend`)
    .set('origin', ORIGIN)
    .set('idempotency-key', opts.key ?? randomUUID());
  if (opts.auth) req.set('authorization', opts.auth);
  if (opts.cookie) req.set('cookie', opts.cookie);
  return req;
}

async function lookupCookie(email: string, bookingCode: string | null = null) {
  const { token } = await sessions.create({ email, bookingCode });
  const cookie = `${BOOKING_LOOKUP_COOKIE}=${token}`;
  grants.push(lookupGrantKey(cookie));
  return cookie;
}

/** A paid order with every seat ticketed. */
async function ticketed(owner: HistoryOwner, opts: { email?: string; seats?: number } = {}) {
  const order = await h.placeOrder(owner, 'paid', opts);
  const codes = await h.issueTickets(order.id, order.seatIds);
  return { ...order, codes };
}

const requestId = (res: request.Response) =>
  ticketEmailReceiptSchema.parse((res.body as { data: unknown }).data).requestId;

const resendRows = (orderId: string) =>
  db('ticket_email_requests')
    .where({ order_id: orderId, kind: 'resend' })
    .orderBy('created_at')
    .select<{ id: string; idempotency_key: string; status: string }[]>(
      'id',
      'idempotency_key',
      'status',
    );

describe('POST /orders/:id/tickets/resend as the customer', () => {
  it('saves a resend request for the order and answers 202 with its id', async () => {
    const me = await h.customer();
    const order = await ticketed(me);
    const key = randomUUID();

    const res = await resend(order.id, { auth: me.authorization, key }).expect(202);
    expect(res.headers['cache-control']).toBe('no-store');
    const rows = await resendRows(order.id);
    expect(rows).toEqual([{ id: requestId(res), idempotency_key: key, status: 'pending' }]);
  });

  it('returns the same request for a retry with the same key, even at the same time', async () => {
    const me = await h.customer();
    const order = await ticketed(me);
    const key = randomUUID();

    const [a, b] = await Promise.all([
      resend(order.id, { auth: me.authorization, key }).expect(202),
      resend(order.id, { auth: me.authorization, key }).expect(202),
    ]);
    const again = await resend(order.id, { auth: me.authorization, key }).expect(202);
    expect(new Set([requestId(a), requestId(b), requestId(again)]).size).toBe(1);
    expect(await resendRows(order.id)).toHaveLength(1);
  });

  it(`allows ${RESEND_LIMIT} resends per order in the window, counted one at a time`, async () => {
    const me = await h.customer();
    const order = await ticketed(me);
    const other = await ticketed(me);

    const results = await Promise.all(
      Array.from({ length: RESEND_LIMIT + 2 }, () => resend(order.id, { auth: me.authorization })),
    );
    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual([
      ...Array<number>(RESEND_LIMIT).fill(202),
      ...Array<number>(2).fill(429),
    ]);
    const limited = results.find((r) => r.status === 429)!;
    expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
    expect(await resendRows(order.id)).toHaveLength(RESEND_LIMIT);

    // A retry of a saved resend still answers, and other orders keep their own count.
    const saved = (await resendRows(order.id))[0]!;
    const retry = await resend(order.id, {
      auth: me.authorization,
      key: saved.idempotency_key,
    }).expect(202);
    expect(requestId(retry)).toBe(saved.id);
    await resend(other.id, { auth: me.authorization }).expect(202);
  });

  it('rejects a key already used for another order or for the first email', async () => {
    const me = await h.customer();
    const first = await ticketed(me);
    const second = await ticketed(me);
    const key = randomUUID();
    await resend(first.id, { auth: me.authorization, key }).expect(202);

    const reused = await resend(second.id, { auth: me.authorization, key }).expect(409);
    expect(reused.body.code).toBe('ORDER.IDEMPOTENCY_CONFLICT');

    const initialKey = randomUUID();
    await db('ticket_email_requests').insert({
      order_id: second.id,
      kind: 'initial',
      idempotency_key: initialKey,
    });
    const initial = await resend(second.id, { auth: me.authorization, key: initialKey }).expect(
      409,
    );
    expect(initial.body.code).toBe('ORDER.IDEMPOTENCY_CONFLICT');
    expect(await resendRows(second.id)).toHaveLength(0);
  });

  it('answers 404 for another customer’s order, a guest order with the same email and an unknown id', async () => {
    const me = await h.customer();
    const someone = await h.customer();
    const theirs = await ticketed(someone);
    const guestWithMyEmail = await ticketed(guestOwner(), { email: me.email });

    for (const id of [theirs.id, guestWithMyEmail.id, randomUUID()]) {
      const res = await resend(id, { auth: me.authorization }).expect(404);
      expect(res.body.code).toBe('ORDER.NOT_FOUND');
    }
    expect(await db('ticket_email_requests').where({ kind: 'resend' })).toHaveLength(0);
  });

  it('answers 409 when the order has no full set of tickets', async () => {
    const me = await h.customer();
    const paidWithoutTickets = await h.placeOrder(me, 'paid');
    const pending = await h.placeOrder(me, 'pending');
    const partial = await h.placeOrder(me, 'paid', { seats: 2 });
    await h.issueTickets(partial.id, partial.seatIds.slice(0, 1));

    for (const { id } of [paidWithoutTickets, pending, partial]) {
      const res = await resend(id, { auth: me.authorization }).expect(409);
      expect(res.body.code).toBe('ORDER.TICKETS_NOT_ISSUED');
    }
    expect(await db('ticket_email_requests').where({ kind: 'resend' })).toHaveLength(0);
  });

  it('rejects a signed-out session even with the order id', async () => {
    const me = await h.customer('logged_out');
    const order = await ticketed(me);
    await resend(order.id, { auth: me.authorization }).expect(401);
  });
});

describe('POST /orders/:id/tickets/resend as a verified guest', () => {
  it('resends a guest order of the verified email', async () => {
    const email = newEmail();
    const order = await ticketed(guestOwner(), { email });
    const res = await resend(order.id, { cookie: await lookupCookie(email) }).expect(202);
    expect((await resendRows(order.id)).map((r) => r.id)).toEqual([requestId(res)]);
  });

  it('answers 404 outside the verified email or booking code', async () => {
    const email = newEmail();
    const me = await h.customer();
    const mine = await ticketed(guestOwner(), { email });
    const sibling = await ticketed(guestOwner(), { email });
    const otherEmail = await ticketed(guestOwner(), { email: newEmail() });
    const customerOrder = await ticketed(me, { email });

    const cookie = await lookupCookie(email);
    for (const id of [otherEmail.id, customerOrder.id, randomUUID()])
      await resend(id, { cookie }).expect(404);

    const filtered = await lookupCookie(email, mine.bookingCode);
    await resend(sibling.id, { cookie: filtered }).expect(404);
    await resend(mine.id, { cookie: filtered }).expect(202);
  });

  it('asks to verify again without a live grant, and never accepts the checkout cookie', async () => {
    const email = newEmail();
    const order = await ticketed(guestOwner(), { email });
    const cookie = await lookupCookie(email);
    await redis.del(lookupGrantKey(cookie));

    await resend(order.id).expect(401);
    await resend(order.id, { cookie }).expect(401);
    await resend(order.id, { cookie: `${BOOKING_LOOKUP_COOKIE}=${'x'.repeat(43)}` }).expect(401);
    await resend(order.id, { cookie: guestCookie('a'.repeat(43)) }).expect(401);
    expect(await resendRows(order.id)).toHaveLength(0);
  });

  it('prefers the signed-in account over a lookup cookie', async () => {
    const email = newEmail();
    const me = await h.customer();
    const guestOrder = await ticketed(guestOwner(), { email });
    await resend(guestOrder.id, {
      auth: me.authorization,
      cookie: await lookupCookie(email),
    }).expect(404);
  });
});

describe('POST /orders/:id/tickets/resend request checks', () => {
  it('requires an allowed Origin and a UUID key', async () => {
    const me = await h.customer();
    const order = await ticketed(me);
    await request(app)
      .post(`/api/v1/orders/${order.id}/tickets/resend`)
      .set('authorization', me.authorization)
      .set('idempotency-key', randomUUID())
      .expect(403);
    await resend(order.id, { auth: me.authorization, key: 'not-a-uuid' }).expect(400);
    await request(app)
      .post(`/api/v1/orders/${order.id}/tickets/resend`)
      .set('origin', ORIGIN)
      .set('authorization', me.authorization)
      .expect(400);
    expect(await resendRows(order.id)).toHaveLength(0);
  });
});

describe('delivering a resend', () => {
  const reader = () =>
    new OrderTicketsService(
      new OrdersRepository(db),
      createTicketsModule(db, new TicketHoldersReader()).issuance,
    );

  it('sends every issued code to the saved email with its own key, once', async () => {
    const email = newEmail();
    const order = await ticketed(guestOwner(), { email, seats: 3 });
    await db('ticket_email_requests').insert({
      order_id: order.id,
      kind: 'initial',
      idempotency_key: randomUUID(),
    });
    const cookie = await lookupCookie(email);
    const key = randomUUID();
    await resend(order.id, { cookie, key }).expect(202);

    const send = vi.fn().mockResolvedValue({ id: randomUUID() });
    send.mockResolvedValueOnce({ id: randomUUID() });
    await createDeliveryModule(db)
      .wire({
        tickets: reader(),
        refundOrders: { forRefundMail: async () => undefined },
        refunds: { isAwaitingAccount: async () => false },
        mailer: { send },
      })
      .ticketDelivery.runBatch();

    expect(send).toHaveBeenCalledTimes(2);
    const calls = send.mock.calls.map(
      ([input]) =>
        input as {
          to: string;
          idempotencyKey: string;
          data: { tickets: { ticketCode: string }[] };
        },
    );
    for (const call of calls) {
      expect(call.to).toBe(email);
      expect(call.data.tickets.map((t) => t.ticketCode).sort()).toEqual([...order.codes].sort());
    }
    expect(calls.map((c) => c.idempotencyKey)).toContain(key);
    expect(new Set(calls.map((c) => c.idempotencyKey)).size).toBe(2);
    expect(await resendRows(order.id)).toMatchObject([{ status: 'accepted' }]);

    // Retrying the same resend after it was accepted sends nothing new.
    await resend(order.id, { cookie, key }).expect(202);
    await createDeliveryModule(db)
      .wire({
        tickets: reader(),
        refundOrders: { forRefundMail: async () => undefined },
        refunds: { isAwaitingAccount: async () => false },
        mailer: { send },
      })
      .ticketDelivery.runBatch();
    expect(send).toHaveBeenCalledTimes(2);
    expect(await db('tickets').where({ order_id: order.id })).toHaveLength(3);
  });

  it('leaves out used tickets, and stops offering a resend once all are used', async () => {
    const me = await h.customer();
    const order = await ticketed(me, { seats: 2 });
    const checkIn = (seatId: string) =>
      db('tickets')
        .where({ order_id: order.id, seat_id: seatId })
        .update({ checked_in_at: db.raw('clock_timestamp()'), checked_in_by: me.userId });
    const detail = async () =>
      (
        await request(app)
          .get(`/api/v1/me/orders/${order.id}`)
          .set('authorization', me.authorization)
          .expect(200)
      ).body.data;
    await checkIn(order.seatIds[0]!);
    expect((await detail()).availableActions).toEqual(['view_tickets', 'resend_tickets']);
    await resend(order.id, { auth: me.authorization }).expect(202);

    const send = vi.fn().mockResolvedValue({ id: randomUUID() });
    await createDeliveryModule(db)
      .wire({
        tickets: reader(),
        refundOrders: { forRefundMail: async () => undefined },
        refunds: { isAwaitingAccount: async () => false },
        mailer: { send },
      })
      .ticketDelivery.runBatch();
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]![0].data.tickets).toMatchObject([{ ticketCode: order.codes[1] }]);

    await checkIn(order.seatIds[1]!);
    const used = await detail();
    expect(used.availableActions).toEqual(['view_tickets']);
    expect(used.tickets).toHaveLength(2);
    for (const ticket of used.tickets)
      expect(ticket).toMatchObject({ status: 'checked_in', ticketCode: null, qrPayload: null });
    const res = await resend(order.id, { auth: me.authorization }).expect(409);
    expect(res.body.code).toBe('ORDER.TICKETS_NOT_ISSUED');
  });

  it('keeps the same key after a lost acceptance', async () => {
    const me = await h.customer();
    const order = await ticketed(me);
    await resend(order.id, { auth: me.authorization }).expect(202);

    const send = vi.fn().mockResolvedValueOnce(undefined).mockResolvedValue({ id: randomUUID() });
    await createDeliveryModule(db)
      .wire({
        tickets: reader(),
        refundOrders: { forRefundMail: async () => undefined },
        refunds: { isAwaitingAccount: async () => false },
        mailer: { send },
      })
      .ticketDelivery.runBatch();
    await db('ticket_email_requests').update({ next_attempt_at: db.raw("now()-interval '1s'") });
    await createDeliveryModule(db)
      .wire({
        tickets: reader(),
        refundOrders: { forRefundMail: async () => undefined },
        refunds: { isAwaitingAccount: async () => false },
        mailer: { send },
      })
      .ticketDelivery.runBatch();

    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[0]).toEqual(send.mock.calls[1]);
    expect(await resendRows(order.id)).toMatchObject([{ status: 'accepted' }]);
  });
});
