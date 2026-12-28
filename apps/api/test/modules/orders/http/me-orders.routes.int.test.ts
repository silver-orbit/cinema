import { bookingDetailSchema, bookingSummarySchema } from '@repo/contracts';
import { useTestDb } from '@test/support/database';
import { createHistoryFixture, type HistoryFixture } from '@test/support/factories/history';
import { makeUserRow } from '@test/support/factories/users';
import { adminBearer, createTestApp } from '@test/support/helpers';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';

const { db } = useTestDb();
const app = createTestApp({ db });
const LIST = '/api/v1/me/orders';
const MINUTE = 60;

let h: HistoryFixture;
beforeEach(async () => {
  h = await createHistoryFixture(db);
});
const customer = (...args: Parameters<HistoryFixture['customer']>) => h.customer(...args);
const placeOrder = (...args: Parameters<HistoryFixture['placeOrder']>) => h.placeOrder(...args);
const issueTickets = (...args: Parameters<HistoryFixture['issueTickets']>) =>
  h.issueTickets(...args);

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
