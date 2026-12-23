import { AccessTokenService } from '@/common/auth';
import { newBookingCode } from '@/modules/orders/services/order-identity';
import { bookingDetailSchema, bookingSummarySchema } from '@repo/contracts';
import { useTestDb } from '@test/support/database';
import { createOrderFixture } from '@test/support/factories/orders';
import { makeUserRow } from '@test/support/factories/users';
import { adminBearer, createTestApp, testConfig } from '@test/support/helpers';
import { randomInt, randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';

const { db } = useTestDb();
const app = createTestApp({ db });
const LIST = '/api/v1/me/orders';
const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const MINUTE = 60;

type Fixture = Awaited<ReturnType<typeof createOrderFixture>>;
let fixture: Fixture;
let layoutId: string;
let column = 1;
/** Database time when the test started; every inserted time is relative to it. */
let base: number;

beforeEach(async () => {
  fixture = await createOrderFixture(db);
  column = 1;
  const { rows } = await db.raw<{ rows: { now: Date }[] }>('select now() as now');
  base = rows[0]!.now.getTime();
  const showtime = await db('showtimes')
    .where({ id: fixture.order.showtimeId })
    .first<{ layout_id: string }>('layout_id');
  layoutId = showtime.layout_id;
});

/** A throwaway code in the ticket format; never a real one. */
const fakeTicketCode = () =>
  Array.from({ length: 16 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
const at = (seconds: number) => new Date(base + seconds * 1000);

async function customer(sessionState: 'live' | 'logged_out' = 'live') {
  const user = makeUserRow();
  await db('users').insert({ ...user, role: 'customer' });
  const sessionId = randomUUID();
  const later = new Date(Date.now() + 600_000);
  await db('auth_sessions').insert({
    id: sessionId,
    user_id: user.id,
    remember: false,
    last_refreshed_at: new Date(),
    idle_expires_at: later,
    absolute_expires_at: later,
    ...(sessionState === 'logged_out' && { revoked_at: new Date(), revoked_reason: 'logout' }),
  });
  const jwt = await new AccessTokenService(testConfig().auth.jwt).issue({
    userId: user.id,
    sessionId,
    role: 'customer',
  });
  return { userId: user.id, email: user.email, sessionId, authorization: `Bearer ${jwt}` };
}

type Kind = 'pending' | 'stale_payment' | 'paid' | 'cancelled';
type Owner = { userId: string } | { guestSessionHash: string };

/**
 * Inserts an order straight into the tables so one account can hold many orders on one screening.
 * Times are seconds from now; every row satisfies the order constraints.
 */
async function placeOrder(
  owner: Owner,
  kind: Kind,
  opts: { createdAt?: number; seats?: number; email?: string; id?: string } = {},
) {
  const id = opts.id ?? randomUUID();
  const created = opts.createdAt ?? -10 * MINUTE;
  const times: Record<Kind, Record<string, unknown>> = {
    pending: { status: 'pending', version: 1, expires_at: at(3 * MINUTE) },
    stale_payment: {
      status: 'pending_payment',
      version: 2,
      confirmed_at: at(created + 60),
      payment_expires_at: at(created + 6 * MINUTE),
      expires_at: at(created + 7 * MINUTE),
    },
    paid: {
      status: 'paid',
      version: 3,
      confirmed_at: at(created + 60),
      payment_expires_at: at(created + 6 * MINUTE),
      expires_at: at(created + 7 * MINUTE),
      paid_at: at(created + 2 * MINUTE),
    },
    cancelled: {
      status: 'cancelled',
      version: 2,
      expires_at: at(created + 3 * MINUTE),
      cancelled_at: at(created + 60),
    },
  };
  const seatCount = opts.seats ?? 1;
  await db('orders').insert({
    id,
    booking_code: newBookingCode(),
    showtime_id: fixture.order.showtimeId,
    user_id: 'userId' in owner ? owner.userId : null,
    guest_session_hash: 'guestSessionHash' in owner ? owner.guestSessionHash : null,
    contact_name: 'Test Customer',
    contact_email: opts.email ?? 'customer@example.com',
    cinema_name: 'Cinema',
    room_name: 'Room',
    movie_title: 'Movie',
    start_at: fixture.order.startAt,
    total_amount: 80000 * seatCount,
    idempotency_key: randomUUID(),
    request_hash: 'a'.repeat(64),
    created_at: at(created),
    ...times[kind],
  });
  const seatIds: string[] = [];
  for (let i = 0; i < seatCount; i++) {
    const seatId = randomUUID();
    const n = column++;
    await db('seats').insert({
      id: seatId,
      layout_id: layoutId,
      seat_type_code: 'COUPLE',
      row_label: 'C',
      column_number: n,
      x: n,
      y: 2,
    });
    await db('order_seats').insert({
      order_id: id,
      seat_id: seatId,
      showtime_id: fixture.order.showtimeId,
      layout_id: layoutId,
      seat_label: `C${n}`,
      seat_type_code: 'COUPLE',
      max_occupancy: 2,
      unit_amount: 80000,
      released_at: kind === 'paid' || kind === 'pending' ? null : at(created + 3 * MINUTE),
    });
    seatIds.push(seatId);
  }
  return { id, seatIds };
}

async function issueTickets(orderId: string, seatIds: string[]) {
  const rows = seatIds.map((seatId) => ({
    order_id: orderId,
    seat_id: seatId,
    ticket_code: fakeTicketCode(),
  }));
  await db('tickets').insert(rows);
  return rows.map((r) => r.ticket_code);
}

const list = (authorization: string, query = '') =>
  request(app)
    .get(LIST + query)
    .set('authorization', authorization);
const detail = (authorization: string, id: string) =>
  request(app).get(`${LIST}/${id}`).set('authorization', authorization);

describe('GET /me/orders', () => {
  it('returns an empty first page for a customer without orders', async () => {
    const { authorization } = await customer();
    const res = await list(authorization).expect(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.data).toEqual([]);
    expect(res.body.meta).toMatchObject({ total: 0, page: 1, limit: 20, hasNextPage: false });
  });

  it('pages newest first with a stable order for orders created at the same time', async () => {
    const me = await customer();
    const sameTime = -5 * MINUTE;
    const ids = [randomUUID(), randomUUID(), randomUUID()];
    for (const id of ids) await placeOrder(me, 'cancelled', { createdAt: sameTime, id });
    const newest = await placeOrder(me, 'pending', { createdAt: -MINUTE });
    const oldest = await placeOrder(me, 'cancelled', { createdAt: -30 * MINUTE });
    const expected = [newest.id, ...[...ids].sort().reverse(), oldest.id];

    const seen: string[] = [];
    for (const page of [1, 2, 3]) {
      const res = await list(me.authorization, `?page=${page}&limit=2`).expect(200);
      for (const item of res.body.data) expect(bookingSummarySchema.parse(item)).toEqual(item);
      expect(res.body.meta).toMatchObject({ total: 5, page, limit: 2, totalPages: 3 });
      seen.push(...res.body.data.map((o: { orderId: string }) => o.orderId));
    }
    expect(seen).toEqual(expected);
  });

  it('lists only the caller’s orders, never guest orders with the same email', async () => {
    const me = await customer();
    const other = await customer();
    const mine = await placeOrder(me, 'paid', { email: me.email });
    await placeOrder(other, 'paid', { email: me.email });
    await placeOrder({ guestSessionHash: 'b'.repeat(64) }, 'paid', { email: me.email });

    const res = await list(me.authorization).expect(200);
    expect(res.body.data.map((o: { orderId: string }) => o.orderId)).toEqual([mine.id]);
  });

  it('shows an unpaid order past its deadline as expired before cleanup, without changing it', async () => {
    const me = await customer();
    const { id } = await placeOrder(me, 'stale_payment');
    const before = await db('orders')
      .where({ id })
      .first<Record<string, unknown>>('status', 'version', 'updated_at');

    const res = await list(me.authorization).expect(200);
    expect(res.body.data[0]).toMatchObject({ orderId: id, status: 'expired' });
    expect(await db('orders').where({ id }).first('status', 'version', 'updated_at')).toEqual(
      before,
    );
  });

  it('never exposes tickets, QR codes, contact details or owner data in the list', async () => {
    const me = await customer();
    const { id, seatIds } = await placeOrder(me, 'paid', { email: me.email });
    const codes = await issueTickets(id, seatIds);

    const res = await list(me.authorization).expect(200);
    const text = JSON.stringify(res.body);
    for (const secret of [...codes, me.email, me.userId, 'Test Customer', 'a'.repeat(64)])
      expect(text).not.toContain(secret);
    expect(Object.keys(res.body.data[0]).sort()).toEqual(
      Object.keys(bookingSummarySchema.shape).sort(),
    );
  });

  it('rejects bad paging with 400', async () => {
    const { authorization } = await customer();
    await list(authorization, '?limit=101').expect(400);
    await list(authorization, '?page=0').expect(400);
  });
});

describe('GET /me/orders/:id', () => {
  it('returns lines, payment state and tickets of a paid order with issued tickets', async () => {
    const me = await customer();
    const { id, seatIds } = await placeOrder(me, 'paid', { seats: 2 });
    const codes = await issueTickets(id, seatIds);

    const res = await detail(me.authorization, id).expect(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(bookingDetailSchema.parse(res.body.data)).toEqual(res.body.data);
    expect(res.body.data).toMatchObject({
      orderId: id,
      status: 'paid',
      totalAmount: 160000,
      availableActions: ['view_tickets', 'resend_tickets'],
      items: [
        { kind: 'seat', label: 'C1', maxOccupancy: 2 },
        { kind: 'seat', label: 'C2', maxOccupancy: 2 },
      ],
    });
    expect(res.body.data.paidAt).not.toBeNull();
    expect(res.body.data.ticketsIssuedAt).not.toBeNull();
    expect(res.body.data.tickets.map((t: { ticketCode: string }) => t.ticketCode).sort()).toEqual(
      [...codes].sort(),
    );
    for (const ticket of res.body.data.tickets) expect(ticket.qrPayload).toBe(ticket.ticketCode);
  });

  it('shows a paid order without tickets yet with no codes and no actions', async () => {
    const me = await customer();
    const { id } = await placeOrder(me, 'paid');
    const res = await detail(me.authorization, id).expect(200);
    expect(res.body.data).toMatchObject({
      status: 'paid',
      ticketsIssuedAt: null,
      tickets: [],
      availableActions: [],
    });
  });

  it('shows a pending order with no tickets and does not extend it', async () => {
    const me = await customer();
    const { id } = await placeOrder(me, 'pending');
    const before = await db('orders')
      .where({ id })
      .first<Record<string, unknown>>('expires_at', 'version');
    const res = await detail(me.authorization, id).expect(200);
    expect(res.body.data).toMatchObject({
      status: 'pending',
      paidAt: null,
      paymentExpiresAt: null,
      tickets: [],
      availableActions: [],
    });
    expect(await db('orders').where({ id }).first('expires_at', 'version')).toEqual(before);
  });

  it('reads a stale pending_payment order as expired with no actions', async () => {
    const me = await customer();
    const { id } = await placeOrder(me, 'stale_payment');
    const res = await detail(me.authorization, id).expect(200);
    expect(res.body.data).toMatchObject({ status: 'expired', availableActions: [], tickets: [] });
  });

  it('returns the same 404 for another account, a guest order with my email and an unknown id', async () => {
    const me = await customer();
    const other = await customer();
    const theirs = await placeOrder(other, 'paid', { email: me.email });
    await issueTickets(theirs.id, theirs.seatIds);
    const guest = await placeOrder({ guestSessionHash: 'c'.repeat(64) }, 'paid', {
      email: me.email,
    });

    for (const id of [theirs.id, guest.id, randomUUID()]) {
      const res = await detail(me.authorization, id).expect(404);
      expect(res.body.code).toBe('ORDER.NOT_FOUND');
      expect(JSON.stringify(res.body)).not.toContain('ticket');
    }
  });

  it('rejects a malformed id with 400', async () => {
    const { authorization } = await customer();
    await detail(authorization, 'not-a-uuid').expect(400);
  });
});

describe('session', () => {
  it('returns 403 to a staff or admin account, like the /orders routes', async () => {
    const admin = makeUserRow();
    await db('users').insert({ ...admin, role: 'admin' });
    const authorization = await adminBearer(db, admin.id);
    const { id } = await placeOrder({ userId: admin.id }, 'paid');

    expect((await list(authorization).expect(403)).body.code).toBe('FORBIDDEN');
    await detail(authorization, id).expect(403);
  });

  it('requires a sign-in for both routes', async () => {
    await request(app).get(LIST).expect(401);
    await request(app).get(`${LIST}/${randomUUID()}`).expect(401);
  });

  it('rejects a token whose session was logged out or revoked', async () => {
    const me = await customer();
    const { id } = await placeOrder(me, 'paid');
    await list(me.authorization).expect(200);
    await db('auth_sessions')
      .where({ id: me.sessionId })
      .update({ revoked_at: new Date(), revoked_reason: 'logout' });

    await list(me.authorization).expect(401);
    await detail(me.authorization, id).expect(401);

    const signedOut = await customer('logged_out');
    await list(signedOut.authorization).expect(401);
  });
});
