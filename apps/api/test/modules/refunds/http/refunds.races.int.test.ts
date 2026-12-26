import { createApp } from '@/app';
import { composeApi, type createAppModule } from '@/app.module';
import { AccessTokenService } from '@/common/auth';
import { ConfigService } from '@/config';
import { TmdbClient } from '@/modules/movies';
import { newGuestSession } from '@/modules/orders/services/order-identity';
import { createLogger, signPaymentEvent, type PaymentEvent } from '@repo/backend';
import { refundViewSchema } from '@repo/contracts';
import { useTestDb } from '@test/support/database';
import { createOrderFixture, guestCookie, seedCheckout } from '@test/support/factories/orders';
import { makeUserRow } from '@test/support/factories/users';
import { adminBearer, testEnv } from '@test/support/helpers';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { db } = useTestDb();
const KEY = 'k'.repeat(36),
  SECRET = 's'.repeat(36);
const env = testEnv({ PAYMENT_CALLBACK_KEY: KEY, PAYMENT_CALLBACK_SECRET: SECRET });
const config = new ConfigService(env);
const accessTokens = new AccessTokenService(config.auth.jwt);
const origin = config.app.corsOrigins[0]!;
const EMAIL = 'guest@example.com';
const GRANT = 'guest'.padEnd(43, 'x');
const NUMBER = '0123456789';
const account = { bankBin: '970436', accountNumber: NUMBER, accountName: 'Nguyen Van An' };
const TOTAL = 210_000;
const at = (s: number) => new Date(Date.now() + s * 1000);

function build() {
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
      find: (t) => Promise.resolve(t === GRANT ? { email: EMAIL, bookingCode: null } : undefined),
      end: vi.fn(),
    },
  });
  const app = createApp(
    config,
    createLogger(env, 'api'),
    module as unknown as ReturnType<typeof createAppModule>,
  );
  return { app, expiration: module.expiration };
}
let app: ReturnType<typeof build>['app'];
let expiration: ReturnType<typeof build>['expiration'];
let fx: Awaited<ReturnType<typeof createOrderFixture>>;
let orderId: string;

async function reset() {
  ({ app, expiration } = build());
}
beforeEach(async () => {
  await reset();
  fx = await createOrderFixture(db);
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
  orderId = await seedCheckout(db, fx.order, 'pending');
  await db('orders').update({
    status: 'pending_payment',
    version: 2,
    created_at: at(-400),
    confirmed_at: at(-360),
    payment_expires_at: at(-60),
    expires_at: at(60),
  });
});

const evt = (over: object = {}) =>
  ({
    eventId: randomUUID(),
    paymentId: randomUUID(),
    orderId,
    currency: 'VND',
    status: 'succeeded',
    amount: TOTAL,
    occurredAt: at(-30).toISOString(),
    ...over,
  }) as PaymentEvent;
async function pay(input: PaymentEvent) {
  const ts = String(Math.floor(Date.now() / 1000));
  const raw = JSON.stringify(input);
  return request(app)
    .post('/api/v1/internal/payment-events')
    .set({
      'content-type': 'application/json',
      'x-api-key': KEY,
      'x-event-id': input.eventId,
      'x-timestamp': ts,
      'x-signature': signPaymentEvent(SECRET, ts, input.eventId, Buffer.from(raw)),
    })
    .send(raw);
}
const outcome = (r: request.Response) => String(r.body.data?.outcome ?? r.status);
async function cancel(body: object = { version: 3, account }, id = orderId) {
  return request(app)
    .post(`/api/v1/orders/${id}/refunds`)
    .set({ origin, cookie: `booking_lookup=${GRANT}` })
    .send(body);
}
async function submit(refundId: string, body: object = account, id = orderId) {
  return request(app)
    .put(`/api/v1/orders/${id}/refunds/${refundId}/account`)
    .set({ origin, cookie: `booking_lookup=${GRANT}` })
    .send(body);
}
async function book(token = newGuestSession()) {
  return request(app)
    .post('/api/v1/orders')
    .set({ origin, 'idempotency-key': randomUUID(), cookie: guestCookie(token) })
    .send(fx.input);
}
/** Money that Core knows it received for the order is at least what it promises back. */
async function invariants() {
  const [{ received }] = await db('payment_events')
    .where({ status: 'succeeded' })
    .select<[{ received: number }]>(db.raw('coalesce(sum(amount),0)::int as received'));
  const [{ promised }] = await db('refunds').select<[{ promised: number }]>(
    db.raw('coalesce(sum(amount),0)::int as promised'),
  );
  expect(promised).toBeLessThanOrEqual(received);
  const live = await db('order_seats').whereNull('released_at').select('seat_id');
  expect(live.length).toBeLessThanOrEqual(1);
  const paid = await db('orders').where({ id: orderId, status: 'paid' });
  const mine = await db('order_seats').where({ order_id: orderId }).whereNull('released_at');
  if (paid.length) expect(mine).toHaveLength(1);
  return { received, promised };
}

describe('races', () => {
  for (let round = 0; round < 2; round++)
    it(`cancel vs money on a second link, round ${round}`, async () => {
      expect(outcome(await pay(evt()))).toBe('applied');
      const [c, p] = await Promise.all([cancel(), pay(evt())]);
      expect(c.status).toBe(201);
      expect(outcome(p)).toBe('refund_pending');
      expect(await invariants()).toEqual({ received: 420_000, promised: 378_000 });
    });

  it('cancel racing the very payment that pays the order', async () => {
    const [p, c] = await Promise.all([pay(evt()), cancel()]);
    expect(outcome(p)).toBe('applied');
    expect([201, 409]).toContain(c.status);
    await invariants();
  });

  for (let round = 0; round < 2; round++)
    it(`cancel vs three customers taking the seat, round ${round}`, async () => {
      await pay(evt());
      const [c, ...b] = await Promise.all([cancel(), book(), book(), book()]);
      expect(c.status).toBe(201);
      for (const r of b) expect([201, 409]).toContain(r.status);
      expect(b.filter((r) => r.status === 201).length).toBeLessThanOrEqual(1);
      if (!b.some((r) => r.status === 201)) expect((await book()).status).toBe(201);
      await invariants();
    });

  it('cancel, expiration job, second payment and booking all together', async () => {
    await pay(evt());
    await db('orders').update({ expires_at: at(-1) });
    const showtimeId = fx.order.showtimeId;
    const [c, p, b, ...jobs] = await Promise.all([
      cancel(),
      pay(evt()),
      book(),
      expiration.runBatch(10),
      expiration.expireScreening(showtimeId),
      expiration.expireScreening(showtimeId),
    ]);
    expect(c.status).toBe(201);
    expect(outcome(p)).toBe('refund_pending');
    expect([201, 409]).toContain(b.status);
    expect(jobs[0]).toMatchObject({ failed: 0 });
    expect(await db('orders').where({ id: orderId }).pluck('status')).toEqual(['cancelled']);
    await invariants();
  });

  it('expiration job vs payment at the end of the hold', async () => {
    await db('orders').update({ expires_at: db.raw("clock_timestamp() + interval '40 ms'") });
    const results = await Promise.all([
      pay(evt()),
      pay(evt()),
      ...Array.from({ length: 5 }, () => expiration.expireScreening(fx.order.showtimeId)),
    ]);
    const outcomes = results.slice(0, 2).map((r) => outcome(r as request.Response));
    for (const o of outcomes) expect(['applied', 'refund_pending']).toContain(o);
    expect(outcomes.filter((o) => o === 'applied').length).toBeLessThanOrEqual(1);
    expect(await db('refunds')).toHaveLength(outcomes.filter((o) => o === 'refund_pending').length);
    await invariants();
  });

  for (let round = 0; round < 2; round++)
    it(`cancel vs admin cancelling the showtime, round ${round}`, async () => {
      await pay(evt());
      const admin = makeUserRow();
      await db('users').insert({ ...admin, role: 'admin' });
      const authorization = await adminBearer(db, admin.id);
      const stop = async () =>
        request(app)
          .post(`/api/v1/admin/showtimes/${fx.order.showtimeId}/cancel`)
          .set({ authorization })
          .send({ reason: 'Projector failure' });
      const [c, s, p] = await Promise.all([cancel(), stop(), pay(evt())]);
      expect(c.status).toBe(201);
      expect([200, 409]).toContain(s.status);
      expect(outcome(p)).toBe('refund_pending');
      if (s.status === 409) expect((await stop()).status).toBe(200);
      // Money still lands after the screening is gone.
      expect(outcome(await pay(evt()))).toBe('refund_pending');
      await invariants();
    });

  it('refunds each of many late payments on different links', async () => {
    await db('orders').update({ expires_at: at(-1) });
    const results = await Promise.all(Array.from({ length: 8 }, () => pay(evt())));
    expect(new Set(results.map(outcome))).toEqual(new Set(['refund_pending']));
    expect(await db('refunds')).toHaveLength(8);
    expect(await db('ticket_email_requests')).toHaveLength(8);
    expect(await invariants()).toEqual({ received: 8 * TOTAL, promised: 8 * TOTAL });
  });

  it('refunds one link once for concurrent events with different ids', async () => {
    await db('orders').update({ expires_at: at(-1) });
    const paymentId = randomUUID();
    const results = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        pay(evt({ paymentId: i % 2 ? paymentId.toUpperCase() : paymentId })),
      ),
    );
    expect(results.map(outcome).sort()).toEqual([
      'refund_pending',
      'review',
      'review',
      'review',
      'review',
      'review',
    ]);
    expect(await db('refunds')).toHaveLength(1);
  });

  for (let round = 0; round < 5; round++)
    it(`cancel vs a scan at the door, round ${round}`, async () => {
      await pay(evt());
      // The bill's own start time decides the refund; the screening's decides the door.
      const start = Date.now() + 10 * 60_000;
      await db('showtimes').update({
        start_at: new Date(start),
        end_at: new Date(start + 90 * 60_000),
        blocked_until: new Date(start + 105 * 60_000),
        sales_close_at: new Date(start),
        duration_minutes: 90,
        preroll_minutes: 0,
      });
      const admin = makeUserRow();
      await db('users').insert({ ...admin, role: 'admin' });
      const authorization = await adminBearer(db, admin.id);
      const [ticket] = await db('tickets').pluck<string[]>('id');
      const scan = async () =>
        request(app)
          .post(`/api/v1/admin/tickets/${ticket}/check-in`)
          .set({ authorization })
          .send({});
      const [c, s] = await Promise.all(
        round % 2 ? [cancel(), scan()] : [scan(), cancel()].reverse(),
      );
      const [first, second] = [c!, s!];
      const cancelled = first.status === 201;
      if (cancelled) expect([second.status, second.body.code]).toEqual([409, 'TICKET.CANCELLED']);
      else {
        expect([first.status, first.body.code]).toEqual([422, 'ORDER.ALREADY_USED']);
        expect(second.status).toBe(200);
      }
      expect(await db('refunds')).toHaveLength(cancelled ? 1 : 0);
      expect(await db('tickets').whereNotNull('checked_in_at')).toHaveLength(cancelled ? 0 : 1);
    });

  it('many concurrent cancels', async () => {
    await pay(evt());
    const results = await Promise.all(Array.from({ length: 19 }, () => cancel()));
    const statuses = results.map((r) => r.status);
    expect(statuses.filter((s) => s === 201)).toHaveLength(10);
    expect(statuses.filter((s) => s === 429)).toHaveLength(9);
    expect(await db('refunds')).toHaveLength(1);
    expect(await db('orders').pluck('version')).toEqual([4]);
  });

  it('account submissions race: the saved account is the winner’s', async () => {
    await db('orders').update({ expires_at: at(-1) });
    await pay(evt());
    const [id] = await db('refunds').pluck<string[]>('id');
    const numbers = ['1111111111', '2222222222', '3333333333', '4444444444'];
    const results = await Promise.all(
      numbers.map((accountNumber) => submit(id!, { ...account, accountNumber })),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 409, 409, 409]);
    const winner = numbers[results.findIndex((r) => r.status === 200)];
    expect(await db('refunds').pluck('account_number')).toEqual([winner]);
  });
});

describe('sequences', () => {
  it('paid, cancelled 80%, late money 100%, account submitted, all replays inert', async () => {
    const first = evt(),
      late = evt();
    expect(outcome(await pay(first))).toBe('applied');
    const c = await cancel();
    expect(c.body.data).toMatchObject({ amount: 168_000, percent: 80, source: 'cancellation' });
    expect(outcome(await pay(late))).toBe('refund_pending');
    const refund = await db('refunds').where({ source: 'late_payment' }).first<{ id: string }>();
    const done = await submit(refund.id);
    expect(refundViewSchema.parse(done.body.data)).toMatchObject({
      amount: TOTAL,
      percent: 100,
      status: 'requested',
    });
    // The cancellation refund already has its account.
    expect((await submit(String(c.body.data.refundId))).status).toBe(409);
    for (const e of [first, late]) {
      expect((await pay(e)).body.data.duplicate).toBe(true);
      expect(outcome(await pay({ ...e, eventId: randomUUID() }))).toBe('review');
    }
    expect((await cancel()).body.data.refundId).toBe(c.body.data.refundId);
    expect(await db('refunds')).toHaveLength(2);
    expect(await db('refunds').sum('amount as s').first()).toEqual({ s: String(168_000 + TOTAL) });
    expect(await db('refunds').where({ id: refund.id }).pluck('account_number')).toEqual([NUMBER]);
  });

  it('expired, late money, replay; a refund never makes the order cancellable', async () => {
    await db('orders').update({ expires_at: at(-1) });
    await expiration.runBatch(10);
    const e = evt();
    expect(outcome(await pay(e))).toBe('refund_pending');
    expect((await pay(e)).body.data).toMatchObject({ outcome: 'refund_pending', duplicate: true });
    const c = await cancel();
    expect([c.status, c.body.code]).toEqual([409, 'ORDER.INVALID_STATUS']);
    expect(await db('refunds')).toHaveLength(1);
  });

  it('records money for an unknown order for review and does not fail', async () => {
    const r = await pay(evt({ orderId: randomUUID() }));
    expect([r.status, outcome(r)]).toEqual([200, 'review']);
    expect(await db('payment_events').pluck('reason')).toEqual(['unknown_order']);
  });

  it('never refunds an unconfirmed bill, a wrong amount or a failed attempt', async () => {
    await pay(evt());
    await cancel();
    expect(outcome(await pay(evt({ amount: TOTAL - 1 })))).toBe('review');
    expect(outcome(await pay(evt({ amount: TOTAL * 2 })))).toBe('review');
    expect(outcome(await pay(evt({ status: 'failed', amount: 0 })))).toBe('ignored');
    expect(await db('refunds')).toHaveLength(1);
  });

  it('a failed attempt followed by late money on the same payment id', async () => {
    const e = evt();
    expect(outcome(await pay({ ...e, status: 'failed', amount: 0 } as PaymentEvent))).toBe(
      'ignored',
    );
    await db('orders').update({ expires_at: at(-1) });
    expect(outcome(await pay({ ...e, eventId: randomUUID() }))).toBe('refund_pending');
  });

  it('the same customer can rebook after cancelling, and the old refund stays', async () => {
    await pay(evt());
    await cancel();
    const again = await book(fx.token);
    expect(again.status).toBe(201);
    expect(outcome(await pay(evt()))).toBe('refund_pending');
    const id = String(again.body.data.orderId);
    expect(await db('order_seats').where({ order_id: id, released_at: null })).toHaveLength(1);
    expect((await cancel({ version: 1, account }, id)).status).toBe(409);
  });
});
