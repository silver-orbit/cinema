import { BOOKING_LOOKUP_COOKIE } from '@/modules/orders/http/booking-lookup.dto';
import { lookupSubject } from '@/modules/orders/services/booking-lookup.service';
import { newBookingCode } from '@/modules/orders/services/order-identity';
import { createLogger, type SendEmailBody } from '@repo/backend';
import { createRedis } from '@repo/backend/redis';
import { bookingDetailSchema, bookingSummarySchema, SuccessResponse } from '@repo/contracts';
import { useTestDb } from '@test/support/database';
import { createHistoryFixture, type HistoryFixture } from '@test/support/factories/history';
import { lookupGrantKey } from '@test/support/factories/lookup';
import { guestCookie } from '@test/support/factories/orders';
import { createTestApp, serve, TEST_REDIS_URL, testEnv } from '@test/support/helpers';
import express from 'express';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

type LookupEmail = Extract<SendEmailBody, { template: 'booking-lookup-otp' }>;

const ORIGIN = 'http://localhost:5173';
const BASE = '/api/v1/orders/lookup';
const UNAVAILABLE = 'notification-down@example.com';

const { db } = useTestDb();
const logger = createLogger(testEnv(), 'test');
const redis = createRedis({ REDIS_URL: TEST_REDIS_URL }, logger);
const sent: LookupEmail[] = [];
const emails: string[] = [];
const grants: string[] = [];
let notificationUrl: string;
let h: HistoryFixture;
let app: ReturnType<typeof createTestApp>;

beforeAll(async () => {
  await redis.connect();
  const notify = express();
  notify.use(express.json());
  notify.post('/api/v1/internal/emails', (req, res) => {
    const body = req.body as LookupEmail;
    if (body.to === UNAVAILABLE) {
      res.status(503).end();
      return;
    }
    sent.push(body);
    res.status(202).json(SuccessResponse.of({ id: randomUUID() }));
  });
  notificationUrl = `${await serve(notify)}/api/v1`;
});

beforeEach(async () => {
  h = await createHistoryFixture(db);
  // A fresh app per test, so in-memory rate limits never carry over.
  app = createTestApp({ db, redis, env: { NOTIFICATION_URL: notificationUrl } });
});

afterEach(async () => {
  sent.length = 0;
  const keys = emails.flatMap((email) => {
    const subject = lookupSubject(email);
    return [`api:otp:booking_lookup:${subject}`, `api:otp:cooldown:booking_lookup:${subject}`];
  });
  keys.push(...grants);
  if (keys.length) await redis.del(keys);
  emails.length = 0;
  grants.length = 0;
});

afterAll(async () => {
  if (redis.isReady) await redis.close();
});

/** A unique address per test, so OTP cooldowns never collide. */
function newEmail() {
  const email = `guest-${randomUUID()}@example.com`;
  emails.push(email);
  return email;
}
const guestOwner = () => ({ guestSessionHash: randomUUID().replace(/-/g, '').repeat(2) });

const ask = (body: object) => request(app).post(BASE).set('origin', ORIGIN).send(body);
const confirm = (email: string, code: string) =>
  request(app).post(`${BASE}/verify`).set('origin', ORIGIN).send({ email, code });
const results = (cookie?: string, suffix = '') => {
  const req = request(app).get(`${BASE}/results${suffix}`);
  return cookie ? req.set('cookie', cookie) : req;
};

async function codeFor(email: string) {
  return vi.waitFor(
    () => {
      const mail = sent.find((m) => m.to === email);
      if (!mail) throw new Error('no email yet');
      return mail.data.code;
    },
    { timeout: 3000, interval: 25 },
  );
}

function lookupCookieOf(res: request.Response) {
  const header = [res.headers['set-cookie'] ?? []].flat() as string[];
  const cookie = header.find((c) => c.startsWith(`${BOOKING_LOOKUP_COOKIE}=`));
  if (cookie) grants.push(lookupGrantKey(cookie));
  return cookie;
}

/** Runs the whole flow and returns the cookie header to send back. */
async function verified(email: string, bookingCode?: string) {
  await ask({ email, ...(bookingCode && { bookingCode }) }).expect(202);
  const res = await confirm(email, await codeFor(email)).expect(200);
  return lookupCookieOf(res)!.split(';')[0]!;
}

const ids = (res: request.Response) =>
  (res.body as { data: { orderId: string }[] }).data.map((o) => o.orderId);

describe('POST /orders/lookup', () => {
  it('answers 202 with no body whether or not the email has bookings, and emails only a match', async () => {
    const known = newEmail();
    const unknown = newEmail();
    await h.placeOrder(guestOwner(), 'paid', { email: known });

    const hit = await ask({ email: known }).expect(202);
    const miss = await ask({ email: unknown }).expect(202);
    for (const res of [hit, miss]) {
      expect(res.text).toBe('');
      expect(res.headers['cache-control']).toBe('no-store');
    }

    const code = await codeFor(known);
    expect(code).toMatch(/^\d{6}$/);
    expect(sent.find((m) => m.to === known)).toMatchObject({
      template: 'booking-lookup-otp',
      data: { expiresInMinutes: 10 },
    });
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(sent.map((m) => m.to)).toEqual([known]);
  });

  it('does not email an address whose only bookings were made while signed in', async () => {
    const me = await h.customer();
    emails.push(me.email);
    await h.placeOrder(me, 'paid', { email: me.email });
    await ask({ email: me.email }).expect(202);
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(sent).toEqual([]);
  });

  it('applies the 60-second resend cooldown to every email alike', async () => {
    const known = newEmail();
    const unknown = newEmail();
    await h.placeOrder(guestOwner(), 'paid', { email: known });
    for (const email of [known, unknown]) {
      await ask({ email }).expect(202);
      const again = await ask({ email }).expect(429);
      expect(again.body.code).toBe('AUTH.OTP_RESEND_TOO_SOON');
    }
  });

  it('keeps a code still in use when a later request matches nothing', async () => {
    const email = newEmail();
    await h.placeOrder(guestOwner(), 'paid', { email });
    await ask({ email }).expect(202);
    const code = await codeFor(email);
    // As if the 60 seconds had passed; then a mistyped booking code finds nothing.
    await redis.del(`api:otp:cooldown:booking_lookup:${lookupSubject(email)}`);

    await ask({ email, bookingCode: newBookingCode() }).expect(202);
    expect((await ask({ email }).expect(429)).body.code).toBe('AUTH.OTP_RESEND_TOO_SOON');
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(sent).toHaveLength(1);
    await confirm(email, code).expect(200);
  });

  it('still answers 202 when the email cannot be sent', async () => {
    emails.push(UNAVAILABLE);
    await h.placeOrder(guestOwner(), 'paid', { email: UNAVAILABLE });
    await ask({ email: UNAVAILABLE }).expect(202);
  });

  it('needs an allowed Origin and a valid body', async () => {
    await request(app).post(BASE).send({ email: newEmail() }).expect(403);
    await ask({ email: 'not-an-email' }).expect(400);
    await ask({ email: newEmail(), bookingCode: 'short' }).expect(400);
  });
});

describe('POST /orders/lookup/verify', () => {
  it('opens a 10-minute HttpOnly, Secure, Strict cookie scoped to /api/v1/orders', async () => {
    const email = newEmail();
    await h.placeOrder(guestOwner(), 'paid', { email });
    await ask({ email }).expect(202);
    const res = await confirm(email, await codeFor(email)).expect(200);

    expect(res.headers['cache-control']).toBe('no-store');
    const cookie = lookupCookieOf(res)!;
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/Secure/);
    expect(cookie).toMatch(/SameSite=Strict/);
    expect(cookie).toMatch(/Path=\/api\/v1\/orders(;|$)/);
    expect(cookie).toMatch(/Max-Age=600/);
    const left = new Date(res.body.data.expiresAt).getTime() - Date.now();
    expect(left).toBeGreaterThan(590_000);
    expect(left).toBeLessThanOrEqual(600_000);
    expect(JSON.stringify(res.body)).not.toContain(email);
  });

  it('rejects a wrong code and a code used twice with 422', async () => {
    const email = newEmail();
    await h.placeOrder(guestOwner(), 'paid', { email });
    await ask({ email }).expect(202);
    const code = await codeFor(email);
    const wrong = code === '000000' ? '111111' : '000000';

    expect((await confirm(email, wrong).expect(422)).body.code).toBe('AUTH.OTP_INVALID');
    await confirm(email, code).expect(200);
    expect((await confirm(email, code).expect(422)).body.code).toBe('AUTH.OTP_INVALID');
  });

  it('discards the code after 5 wrong attempts without saying so', async () => {
    const email = newEmail();
    await h.placeOrder(guestOwner(), 'paid', { email });
    await ask({ email }).expect(202);
    const code = await codeFor(email);
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) {
      expect((await confirm(email, wrong).expect(422)).body.code).toBe('AUTH.OTP_INVALID');
    }
    await confirm(email, code).expect(422);
  });

  it('answers wrong codes the same for an email with bookings and one without', async () => {
    const known = newEmail();
    const unknown = newEmail();
    await h.placeOrder(guestOwner(), 'paid', { email: known });
    await ask({ email: known }).expect(202);
    await ask({ email: unknown }).expect(202);
    const code = await codeFor(known);
    const wrong = code === '000000' ? '111111' : '000000';

    const replies = async (email: string) => {
      const seen: string[] = [];
      for (let i = 0; i < 6; i++) {
        const res = await confirm(email, wrong);
        seen.push(`${res.status} ${res.body.code} ${res.body.message}`);
      }
      return seen;
    };
    const forKnown = await replies(known);
    expect(forKnown).toEqual(await replies(unknown));
    expect(new Set(forKnown)).toEqual(
      new Set(['422 AUTH.OTP_INVALID Invalid or expired verification code']),
    );
  });

  it('does not accept a code issued for another email', async () => {
    const a = newEmail();
    const b = newEmail();
    await h.placeOrder(guestOwner(), 'paid', { email: a });
    await ask({ email: a }).expect(202);
    await confirm(b, await codeFor(a)).expect(422);
  });
});

describe('GET /orders/lookup/results', () => {
  it('lists only guest bookings of the verified email, newest first, without tickets', async () => {
    const email = newEmail();
    const me = await h.customer();
    const older = await h.placeOrder(guestOwner(), 'paid', { email, createdAt: -20 * 60 });
    const newer = await h.placeOrder(guestOwner(), 'cancelled', { email, createdAt: -5 * 60 });
    const codes = await h.issueTickets(older.id, older.seatIds);
    await h.placeOrder(me, 'paid', { email });
    await h.placeOrder(guestOwner(), 'paid', { email: newEmail() });

    const cookie = await verified(email);
    const res = await results(cookie).expect(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(ids(res)).toEqual([newer.id, older.id]);
    for (const item of res.body.data) expect(bookingSummarySchema.parse(item)).toEqual(item);
    const text = JSON.stringify(res.body);
    for (const secret of [...codes, email, 'Test Customer']) expect(text).not.toContain(secret);
  });

  it('keeps to the booking code given when the code was requested', async () => {
    const email = newEmail();
    const wanted = await h.placeOrder(guestOwner(), 'paid', { email });
    const other = await h.placeOrder(guestOwner(), 'paid', { email });

    const cookie = await verified(email, wanted.bookingCode);
    expect(ids(await results(cookie).expect(200))).toEqual([wanted.id]);
    await results(cookie, `/${wanted.id}`).expect(200);
    await results(cookie, `/${other.id}`).expect(404);
  });

  it('finds the bookings when the email is typed in another case', async () => {
    const email = newEmail();
    const { id } = await h.placeOrder(guestOwner(), 'paid', { email });
    await ask({ email: `  ${email.toUpperCase()} ` }).expect(202);
    const res = await confirm(email.toUpperCase(), await codeFor(email)).expect(200);
    const cookie = lookupCookieOf(res)!.split(';')[0]!;
    expect(ids(await results(cookie).expect(200))).toEqual([id]);
  });

  it('returns 401 without a lookup, with a forged one, after it expires and for a checkout cookie', async () => {
    const email = newEmail();
    const { id } = await h.placeOrder(guestOwner(), 'paid', { email });
    const cookie = await verified(email);
    await results(cookie).expect(200);

    await results().expect(401);
    await results(`${BOOKING_LOOKUP_COOKIE}=${'A'.repeat(43)}`).expect(401);
    await results(guestCookie(h.fixture.token)).expect(401);

    await redis.del(lookupGrantKey(cookie));
    await results(cookie).expect(401);
    await results(cookie, `/${id}`).expect(401);
  });
});

describe('GET /orders/lookup/results/:id', () => {
  it('returns lines, payment state and tickets of a paid guest booking', async () => {
    const email = newEmail();
    const { id, seatIds } = await h.placeOrder(guestOwner(), 'paid', { email, seats: 2 });
    const codes = await h.issueTickets(id, seatIds);
    const cookie = await verified(email);

    const res = await results(cookie, `/${id}`).expect(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(bookingDetailSchema.parse(res.body.data)).toEqual(res.body.data);
    expect(res.body.data).toMatchObject({
      orderId: id,
      status: 'paid',
      availableActions: ['view_tickets', 'resend_tickets'],
    });
    expect(res.body.data.tickets.map((t: { ticketCode: string }) => t.ticketCode).sort()).toEqual(
      [...codes].sort(),
    );
  });

  it('tells tickets not yet issued apart from a lost lookup', async () => {
    const email = newEmail();
    const { id } = await h.placeOrder(guestOwner(), 'paid', { email });
    const cookie = await verified(email);
    const res = await results(cookie, `/${id}`).expect(200);
    expect(res.body.data).toMatchObject({
      ticketsIssuedAt: null,
      tickets: [],
      availableActions: [],
    });
    await results(undefined, `/${id}`).expect(401);
  });

  it('returns the same 404 for another email, a customer booking with this email and an unknown id', async () => {
    const email = newEmail();
    const me = await h.customer();
    await h.placeOrder(guestOwner(), 'paid', { email });
    const theirs = await h.placeOrder(guestOwner(), 'paid', { email: newEmail() });
    await h.issueTickets(theirs.id, theirs.seatIds);
    const customerOrder = await h.placeOrder(me, 'paid', { email });
    await h.issueTickets(customerOrder.id, customerOrder.seatIds);
    const cookie = await verified(email);

    for (const id of [theirs.id, customerOrder.id, randomUUID()]) {
      const res = await results(cookie, `/${id}`).expect(404);
      expect(res.body.code).toBe('ORDER.NOT_FOUND');
    }
  });

  it('does not let a lookup read the checkout bill or pay for the order', async () => {
    const email = newEmail();
    const { id } = await h.placeOrder(guestOwner(), 'paid', { email });
    const cookie = await verified(email);
    await request(app).get(`/api/v1/orders/${id}`).set('cookie', cookie).expect(404);
    await request(app)
      .post(`/api/v1/orders/${id}/payment`)
      .set('origin', ORIGIN)
      .set('cookie', cookie)
      .send({ version: 3 })
      .expect(404);
  });
});

describe('POST /orders/lookup/logout', () => {
  const logout = (cookie?: string, origin = ORIGIN) => {
    const req = request(app).post(`${BASE}/logout`).set('origin', origin);
    return cookie ? req.set('cookie', cookie) : req;
  };

  it('revokes the grant itself, not only the cookie of this browser', async () => {
    const email = newEmail();
    await h.placeOrder(guestOwner(), 'paid', { email });
    const cookie = await verified(email);
    await results(cookie).expect(200);

    await logout(cookie, 'https://evil.example').expect(403);
    await results(cookie).expect(200);

    const res = await logout(cookie).expect(204);
    expect(String(res.headers['set-cookie'])).toMatch(
      /^booking_lookup=;.*Path=\/api\/v1\/orders;.*Expires=Thu, 01 Jan 1970/,
    );
    await results(cookie).expect(401);
  });

  it('answers 204 without a live lookup', async () => {
    await logout().expect(204);
    await logout(`${BOOKING_LOOKUP_COOKIE}=${'a'.repeat(43)}`).expect(204);
  });
});

describe('cancelling a paid guest booking after a lookup', () => {
  const account = { bankBin: '970436', accountNumber: '0123456789', accountName: 'Nguyen Van An' };
  const cancel = (id: string, cookie: string) =>
    request(app)
      .post(`/api/v1/orders/${id}/refunds`)
      .set('origin', ORIGIN)
      .set('cookie', cookie)
      .send({ version: 3, account });

  it('refunds 80%, voids the tickets and shows the refund on the booking', async () => {
    const email = newEmail();
    const { id, seatIds } = await h.placeOrder(guestOwner(), 'paid', { email, seats: 2 });
    await h.issueTickets(id, seatIds);
    await db('orders')
      .where({ id })
      .update({ start_at: db.raw("now() + interval '48 hours'") });
    const cookie = await verified(email);
    expect((await results(cookie, `/${id}`).expect(200)).body.data.cancellation).toMatchObject({
      allowed: true,
      refundAmount: 128_000,
    });

    expect((await cancel(id, cookie).expect(201)).body.data).toMatchObject({
      status: 'requested',
      percent: 80,
      amount: 128_000,
    });
    const after = bookingDetailSchema.parse(
      (await results(cookie, `/${id}`).expect(200)).body.data,
    );
    expect(after.status).toBe('cancelled');
    expect(after.refunds).toHaveLength(1);
    expect(after.tickets.every((ticket) => ticket.ticketCode === null)).toBe(true);
    expect(await db('order_seats').where({ order_id: id, released_at: null })).toHaveLength(0);
  });

  it('stops at bookings outside the verified email and at expired lookups', async () => {
    const email = newEmail();
    await h.placeOrder(guestOwner(), 'paid', { email });
    const theirs = await h.placeOrder(guestOwner(), 'paid', { email: newEmail() });
    const cookie = await verified(email);
    expect((await cancel(theirs.id, cookie).expect(404)).body.code).toBe('ORDER.NOT_FOUND');
    await redis.del(lookupGrantKey(cookie));
    await cancel(theirs.id, cookie).expect(401);
    expect(await db('refunds')).toHaveLength(0);
  });
});
