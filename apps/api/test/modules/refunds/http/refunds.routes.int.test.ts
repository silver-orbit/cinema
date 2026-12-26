import { createApp } from '@/app';
import { composeApi, type createAppModule } from '@/app.module';
import { AccessTokenService } from '@/common/auth';
import { TicketEmailRepository } from '@/modules/delivery/model/ticket-email.repository';
import { TmdbClient } from '@/modules/movies';
import { newBookingCode } from '@/modules/orders/services/order-identity';
import { OrdersRepository } from '@/modules/orders/model/orders.repository';
import type { BookingLookupSessions } from '@/modules/orders';
import { createLogger } from '@repo/backend';
import { bookingDetailSchema, refundViewSchema, type BookingDetail } from '@repo/contracts';
import { useTestDb } from '@test/support/database';
import { guestCookie, seedPaidOrder } from '@test/support/factories/orders';
import { makeUserRow } from '@test/support/factories/users';
import { testConfig, testEnv } from '@test/support/helpers';
import { randomUUID } from 'node:crypto';
import { pino } from 'pino';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { db } = useTestDb();
const config = testConfig();
const accessTokens = new AccessTokenService(config.auth.jwt);
const ORIGIN = config.app.corsOrigins[0]!;
const EMAIL = 'guest@example.com';
const account = { bankBin: '970436', accountNumber: '0123 456 789', accountName: 'Nguyen Van An' };
const savedAccount = {
  bankBin: '970436',
  accountNumberMasked: '******6789',
  accountName: 'NGUYEN VAN AN',
};
/** Grants by cookie token, standing in for the Redis sessions of the guest lookup (#224). */
const grants = new Map<string, Awaited<ReturnType<BookingLookupSessions['find']>>>();
const token = (name: string) => name.padEnd(43, 'x');

/** A fresh app per test, so its in-memory rate limits start empty. */
function createRefundApp(logger = createLogger(testEnv(), 'api')) {
  const module = composeApi({
    db,
    accessTokens,
    otp: {} as never,
    mailer: {} as never,
    payments: {
      createLink: vi.fn(),
      cancel: vi.fn(),
      listAttempts: vi.fn(),
      transferNotes: vi.fn(),
      listReconciliations: vi.fn(),
      getReconciliation: vi.fn(),
      closeReconciliation: vi.fn(),
    },
    chats: {
      open: vi.fn(),
      isReady: vi.fn(),
      list: vi.fn(),
      get: vi.fn(),
      rename: vi.fn(),
      delete: vi.fn(),
    },
    chatQuota: { take: vi.fn(), giveBack: vi.fn() },
    tmdb: new TmdbClient(config.tmdb),
    http: { allowedOrigins: config.app.corsOrigins },
    lookupSessions: {
      ttlSeconds: 600,
      create: vi.fn(),
      find: (value) => Promise.resolve(grants.get(value)),
      end: vi.fn(),
    },
  });
  return createApp(config, logger, module as unknown as ReturnType<typeof createAppModule>);
}

type Fixture = Awaited<ReturnType<typeof seedPaidOrder>>;
let order: Fixture;
let app: ReturnType<typeof createApp>;
beforeEach(async () => {
  app = createRefundApp();
  order = await seedPaidOrder(db, 1);
  await db('orders').update({ contact_email: EMAIL, total_amount: 230_000 });
  await db('tickets').insert(
    order.seatIds.map((seat_id, i) => ({
      order_id: order.orderId,
      seat_id,
      ticket_code: 'ABCDEFGHJKLMNPQ' + (i ? 'R' : 'S'),
    })),
  );
  grants.clear();
  grants.set(token('guest'), { email: EMAIL, bookingCode: null });
});
afterEach(() => {
  vi.restoreAllMocks();
});

async function signIn(role: 'customer' | 'staff' = 'customer') {
  const user = { ...makeUserRow(), role };
  const cinema_id = role === 'staff' ? order.cinemaId : null;
  await db('users').insert({ ...user, cinema_id });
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
  const jwt = await accessTokens.issue({
    userId: user.id,
    sessionId,
    role,
    cinemaId: cinema_id ?? undefined,
  });
  return { userId: user.id, authorization: `Bearer ${jwt}` };
}
async function ownedByCustomer() {
  const me = await signIn();
  await db('orders').update({ user_id: me.userId, guest_session_hash: null });
  return me;
}

type Caller = { authorization?: string; cookie?: string };
const guest: Caller = { cookie: `booking_lookup=${token('guest')}` };
const url = (suffix = '') => `/api/v1/orders/${order.orderId}/refunds${suffix}`;
const send = (method: 'post' | 'put', path: string, caller: Caller, body: object) =>
  request(app)
    [method](path)
    .set({ origin: ORIGIN, ...caller })
    .send(body);
const cancel = (caller: Caller = guest, body: object = { version: 3, account }) =>
  send('post', url(), caller, body);

/** Moves the screening so that the cancellation deadline is `seconds` from now. */
async function deadlineIn(seconds: number) {
  await db('orders').update({
    start_at: db.raw("clock_timestamp() + interval '24 hours' + make_interval(secs => ?)", [
      seconds,
    ]),
  });
}
async function unchanged() {
  expect(await db('orders').pluck('status')).toEqual(['paid']);
  expect(await db('order_seats').whereNotNull('released_at')).toHaveLength(0);
  expect(await db('refunds')).toHaveLength(0);
  expect(await db('ticket_email_requests')).toHaveLength(0);
}

describe('POST /orders/:id/refunds', () => {
  it('cancels the order, frees the seats and queues 80% for the guest', async () => {
    const res = await cancel().expect(201);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(refundViewSchema.parse(res.body.data)).toMatchObject({
      source: 'cancellation',
      status: 'requested',
      amount: 184_000,
      percent: 80,
      account: savedAccount,
      accountIssue: null,
      completedAt: null,
    });
    expect(JSON.stringify(res.body)).not.toContain('0123456789');
    const saved = await db('orders').first<{ status: string; version: number }>();
    expect(saved).toMatchObject({ status: 'cancelled', version: 4 });
    expect(await db('order_seats').whereNull('released_at')).toHaveLength(0);
    expect(await db('refunds').select('account_number', 'cinema_id')).toEqual([
      { account_number: '0123456789', cinema_id: order.cinemaId },
    ]);
    expect(await db('ticket_email_requests').select('kind', 'data')).toEqual([
      {
        kind: 'refund-requested',
        data: {
          amount: 184_000,
          percent: 80,
          accountNumberMasked: '******6789',
          reason: null,
          latePaymentReason: null,
          transactionRef: null,
        },
      },
    ]);
  });

  it('lets another customer book the released seats', async () => {
    await cancel().expect(201);
    const next = {
      ...order.order,
      bookingCode: newBookingCode(),
      idempotencyKey: randomUUID(),
      guestSessionHash: 'f'.repeat(64),
    };
    await db.transaction((trx) => new OrdersRepository(db).with(trx).create(next));
    expect(await db('order_seats').whereNull('released_at')).toHaveLength(1);
  });

  it('accepts the signed-in owner and shows the refund on their order', async () => {
    const me = await ownedByCustomer();
    const read = async () => {
      const res = await request(app)
        .get('/api/v1/me/orders/' + order.orderId)
        .set('authorization', me.authorization)
        .expect(200);
      return bookingDetailSchema.parse(res.body.data);
    };
    const before = await read();
    expect(before.cancellation).toMatchObject({
      allowed: true,
      reason: null,
      refundPercent: 80,
      refundAmount: 184_000,
    });
    expect(before.refunds).toEqual([]);
    const res = await cancel({ authorization: me.authorization }).expect(201);
    const after: BookingDetail = await read();
    expect(after).toMatchObject({ status: 'cancelled', tickets: [], availableActions: [] });
    expect(after.cancellation).toMatchObject({ allowed: false, reason: 'not_paid' });
    expect(after.refunds).toEqual([res.body.data]);
  });

  it('creates one refund for a double click and keeps the first account', async () => {
    const results = await Promise.all([cancel(), cancel(), cancel()]);
    expect(results.map((r) => r.status)).toEqual([201, 201, 201]);
    expect(new Set(results.map((r) => String(r.body.data.refundId))).size).toBe(1);
    const other = { ...account, accountNumber: '9999999999' };
    const retry = await cancel(guest, { version: 3, account: other }).expect(201);
    expect(retry.body.data.account).toEqual(savedAccount);
    expect(await db('refunds')).toHaveLength(1);
    expect(await db('ticket_email_requests')).toHaveLength(1);
  });

  it('closes exactly 24 hours before the screening', async () => {
    await deadlineIn(-1);
    const late = await cancel().expect(422);
    expect(late.body.code).toBe('ORDER.CANCELLATION_CLOSED');
    await unchanged();
    await deadlineIn(5);
    await cancel().expect(201);
  });

  it('refuses an order too small to refund with its own reason', async () => {
    await db('orders').update({ total_amount: 1 });
    expect((await cancel().expect(422)).body.code).toBe('ORDER.INVALID_TOTAL');
    await unchanged();
  });

  it('checks the deadline again after waiting for the screening lock', async () => {
    await deadlineIn(1);
    const trx = await db.transaction();
    let pending: Promise<request.Response>;
    try {
      await trx('showtimes').forUpdate().first();
      pending = Promise.resolve(cancel());
      await trx.raw('SELECT pg_sleep(1.3)');
    } finally {
      await trx.rollback();
    }
    expect((await pending).body.code).toBe('ORDER.CANCELLATION_CLOSED');
    await unchanged();
  });

  it.each(['concessions', 'ticket'])('refuses once a %s was used', async (used) => {
    const { userId } = await signIn('staff');
    const now = db.raw('clock_timestamp()');
    if (used === 'concessions')
      await db('orders').update({
        concessions_collected_at: now,
        concessions_collected_by: userId,
      });
    else
      await db('tickets')
        .where({ seat_id: order.seatIds[0] })
        .update({ checked_in_at: now, checked_in_by: userId });
    expect((await cancel().expect(422)).body.code).toBe('ORDER.ALREADY_USED');
    await unchanged();
  });

  it('needs a verified email or a customer session', async () => {
    await cancel({}).expect(401);
    await cancel({ cookie: `booking_lookup=${token('expired')}` }).expect(401);
    // The checkout cookie reads the order but must not send money anywhere.
    await cancel({ cookie: guestCookie(order.token) }).expect(401);
    await cancel({ authorization: (await signIn('staff')).authorization }).expect(403);
    await request(app)
      .post(url())
      .set({ ...guest, origin: 'https://evil.example' })
      .send({ version: 3, account })
      .expect(403);
    await unchanged();
  });

  it('answers the same 404 for every order that is not the caller’s', async () => {
    grants.set(token('other'), { email: 'other@example.com', bookingCode: null });
    grants.set(token('code'), { email: EMAIL, bookingCode: 'ABCDEFGHJK' });
    for (const name of ['other', 'code'])
      expect(
        (await cancel({ cookie: `booking_lookup=${token(name)}` }).expect(404)).body.code,
      ).toBe('ORDER.NOT_FOUND');
    await cancel({ authorization: (await signIn()).authorization }).expect(404);
    await unchanged();
    // A customer order is never reachable through a guest lookup of the same email.
    await ownedByCustomer();
    await cancel(guest).expect(404);
  });

  it('rejects stale versions, unpaid orders and any amount from the client', async () => {
    expect((await cancel(guest, { version: 2, account }).expect(409)).body.code).toBe(
      'ORDER.VERSION_CONFLICT',
    );
    await cancel(guest, { version: 3, account, amount: 230_000 }).expect(400);
    await cancel(guest, { version: 3, account: { ...account, bankBin: '000000' } }).expect(400);
    await unchanged();
    await db('orders').update({ status: 'expired', paid_at: null });
    expect((await cancel().expect(409)).body.code).toBe('ORDER.INVALID_STATUS');
    await db('orders').update({ status: 'cancelled', cancelled_at: db.raw('clock_timestamp()') });
    expect((await cancel().expect(409)).body.code).toBe('ORDER.INVALID_STATUS');
  });

  it('rolls everything back when the mail cannot be queued', async () => {
    vi.spyOn(TicketEmailRepository.prototype, 'enqueueRefund').mockRejectedValueOnce(
      new Error('write failed'),
    );
    await cancel().expect(500);
    await unchanged();
    await cancel().expect(201);
  });

  it('limits attempts per caller without locking the owner out', async () => {
    for (let i = 0; i < 10; i++) await cancel({}).expect(401);
    await cancel({}).expect(429);
    await cancel(guest, { version: 3, account: { ...account, accountNumber: '123' } }).expect(400);
    await cancel().expect(201);
  });

  it('limits one address that keeps changing its cookie', async () => {
    for (let i = 0; i < 20; i++)
      await cancel({ cookie: `booking_lookup=${token('try' + i)}` }).expect(401);
    await cancel({ cookie: `booking_lookup=${token('last')}` }).expect(429);
  });

  it('ignores the lookup cookie while a customer is signed in', async () => {
    const { authorization } = await signIn();
    await cancel({ authorization, ...guest }).expect(404);
    await unchanged();
  });

  it('refunds by the terms saved on the order, not the current policy', async () => {
    await db('orders').update({
      cancellation_tiers: JSON.stringify([
        { hours: 72, percent: 90 },
        { hours: 48, percent: 50 },
      ]),
      start_at: db.raw("clock_timestamp() + interval '60 hours'"),
    });
    const res = await cancel().expect(201);
    expect(res.body.data).toMatchObject({ percent: 50, amount: 115_000 });
  });

  it('turns the old tickets away at the door', async () => {
    const staff = await signIn('staff');
    await cancel().expect(201);
    const res = await request(app)
      .post('/api/v1/admin/tickets/verify')
      .set('authorization', staff.authorization)
      .send({ code: 'ABCDEFGHJKLMNPQS' })
      .expect(200);
    expect(res.body.data.result).toBe('cancelled');
  });

  it('never writes the account number to the logs', async () => {
    const lines: string[] = [];
    app = createRefundApp(pino({ level: 'trace' }, { write: (line) => void lines.push(line) }));
    // Postgres quotes the whole row when a check fails.
    await db.raw('ALTER TABLE refunds ADD CONSTRAINT test_refusal CHECK (amount <> 184000)');
    try {
      await cancel().expect(422);
    } finally {
      await db.raw('ALTER TABLE refunds DROP CONSTRAINT test_refusal');
    }
    await cancel(guest, { version: 3, account: { ...account, bankBin: '1' } }).expect(400);
    await cancel().expect(201);
    expect(lines.length).toBeGreaterThanOrEqual(3);
    expect(lines.join('')).not.toMatch(/0123 ?456 ?789/);
  });
});

describe('PUT /orders/:id/refunds/:refundId/account', () => {
  const submit = (refundId: string, caller: Caller = guest, body: object = account) =>
    send('put', url(`/${refundId}/account`), caller, body);

  async function lateRefund(accountIssue?: string) {
    const event_id = randomUUID();
    await db('payment_events').insert({
      event_id,
      payment_id: randomUUID(),
      order_id: order.orderId,
      fingerprint: 'a'.repeat(64),
      status: 'succeeded',
      amount: 230_000,
      currency: 'VND',
      occurred_at: new Date(),
      outcome: 'refund_pending',
      reason: 'order_expired',
    });
    const [row] = await db('refunds')
      .insert({
        order_id: order.orderId,
        cinema_id: order.cinemaId,
        source: 'late_payment',
        payment_event_id: event_id,
        status: 'awaiting_account',
        amount: 230_000,
        percent: 100,
        ...(accountIssue && {
          account_issue: accountIssue,
          bank_bin: '970415',
          account_number: '111111111',
          account_name: 'WRONG NAME',
        }),
      })
      .returning<{ id: string }[]>('id');
    return row!.id;
  }

  it('takes the account for late money on an expired order', async () => {
    await db('orders').update({ status: 'expired', paid_at: null });
    const id = await lateRefund();
    const res = await submit(id).expect(200);
    expect(refundViewSchema.parse(res.body.data)).toMatchObject({
      refundId: id,
      source: 'late_payment',
      status: 'requested',
      amount: 230_000,
      account: savedAccount,
    });
    expect((await submit(id).expect(409)).body.code).toBe('REFUND.INVALID_STATUS');
  });

  it('replaces a wrong account and clears the reason', async () => {
    const id = await lateRefund('Account number does not exist');
    const res = await submit(id).expect(200);
    expect(res.body.data).toMatchObject({ accountIssue: null, account: savedAccount });
  });

  it('accepts one of two simultaneous accounts', async () => {
    const id = await lateRefund();
    const results = await Promise.all([submit(id), submit(id)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  });

  it('hides refunds of other orders and owners', async () => {
    const id = await lateRefund();
    grants.set(token('other'), { email: 'other@example.com', bookingCode: null });
    for (const res of [
      await submit(id, { cookie: `booking_lookup=${token('other')}` }),
      await submit(randomUUID()),
    ]) {
      expect(res.status).toBe(404);
      expect(res.body.code).toBe('REFUND.NOT_FOUND');
    }
    await submit(id, {}).expect(401);
    await submit(id, guest, { ...account, accountNumber: '12-34' }).expect(400);
    expect(await db('refunds').pluck('status')).toEqual(['awaiting_account']);
  });
});
