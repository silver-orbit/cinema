import { useTestDb } from '@test/support/database';
import { makeCinemaRow } from '@test/support/factories/cinemas';
import { createHistoryFixture, type HistoryFixture } from '@test/support/factories/history';
import { signInAs } from '@test/support/factories/sessions';
import { createTestApp } from '@test/support/helpers';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';

const { db } = useTestDb();
const BASE = '/api/v1/admin/orders';
const GUEST = { guestSessionHash: 'b'.repeat(64) };
const DAY = 86_400;

let app: ReturnType<typeof createTestApp>;
let h: HistoryFixture;
let cinemaId: string;
let manager: Awaited<ReturnType<typeof signInAs>>;

type Row = { orderId: string; status: string };
const list = (query: object = {}, auth = manager.authorization) =>
  request(app).get(BASE).query(query).set('authorization', auth);
const get = (id: string, auth = manager.authorization) =>
  request(app).get(`${BASE}/${id}`).set('authorization', auth);
const idsOf = async (query: object = {}, auth?: string) =>
  ((await list(query, auth).expect(200)).body.data as Row[]).map((row) => row.orderId);
const change = (id: string, row: object) => db('orders').where({ id }).update(row);
const account = {
  bank_bin: '970436',
  account_number: '0123456789',
  account_name: 'NGUYEN VAN AN',
};

beforeEach(async () => {
  app = createTestApp({ db });
  h = await createHistoryFixture(db);
  cinemaId = h.fixture.order.cinemaId;
  manager = await signInAs(db, 'manager', cinemaId);
});

describe('GET /admin/orders', () => {
  it('lists newest first with a masked email and nothing private', async () => {
    const guest = await h.placeOrder(GUEST, 'paid', { seats: 2, email: 'nguyenan@gmail.com' });
    await db('order_concessions').insert({
      order_id: guest.id,
      concession_id: h.fixture.input.concessions[0]!.concessionId,
      concession_name: 'Cola',
      quantity: 3,
      unit_amount: 30000,
    });
    const customer = await h.customer();
    const newer = await h.placeOrder(customer, 'pending', { createdAt: -60 });

    const res = await list().expect(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.meta).toMatchObject({ total: 2, page: 1, limit: 20 });
    expect(res.body.data[0]).toMatchObject({ orderId: newer.id, isGuest: false, paidAt: null });
    expect(res.body.data[1]).toEqual({
      orderId: guest.id,
      bookingCode: guest.bookingCode,
      status: 'paid',
      customerName: 'Test Customer',
      customerEmailMasked: 'n***@gmail.com',
      isGuest: true,
      cinemaId,
      cinemaName: 'Cinema',
      movieTitle: 'Movie',
      startAt: h.fixture.order.startAt.toISOString(),
      seatCount: 2,
      concessionCount: 1,
      totalAmount: 160000,
      createdAt: expect.any(String),
      paidAt: expect.any(String),
    });
    expect(res.text).not.toContain('nguyenan@');
  });

  it('filters by booking date in Vietnam, both ends included', async () => {
    const bookedAt = async (iso: string) => {
      const { id } = await h.placeOrder(GUEST, 'cancelled');
      const time = Date.parse(iso);
      await change(id, {
        created_at: new Date(time),
        cancelled_at: new Date(time + 60_000),
        expires_at: new Date(time + 180_000),
      });
      return id;
    };
    await bookedAt('2026-11-30T23:59:59.999+07:00');
    const first = await bookedAt('2026-12-01T00:00:00.000+07:00');
    const last = await bookedAt('2026-12-02T23:59:59.999+07:00');
    await bookedAt('2026-12-03T00:00:00.000+07:00');
    expect(await idsOf({ from: '2026-12-01', to: '2026-12-02' })).toEqual([last, first]);
  });

  it('shows the last seven days by default and limits a range to 31 days', async () => {
    const recent = await h.placeOrder(GUEST, 'cancelled', { createdAt: -6 * DAY });
    await h.placeOrder(GUEST, 'cancelled', { createdAt: -7 * DAY });
    expect(await idsOf()).toEqual([recent.id]);
    await list({ from: '2026-12-01', to: '2026-12-31' }).expect(200);
    await list({ from: '2026-12-01', to: '2027-01-01' }).expect(400);
    await list({ from: '2026-12-01' }).expect(400);
  });

  it('counts an order past its deadline as expired before cleanup', async () => {
    const stale = await h.placeOrder(GUEST, 'stale_payment');
    // One owner cannot hold two open orders on a screening.
    const open = await h.placeOrder({ guestSessionHash: 'c'.repeat(64) }, 'pending', {
      createdAt: -60,
    });
    const paid = await h.placeOrder(GUEST, 'paid');
    const cleaned = await h.placeOrder(GUEST, 'cancelled', { createdAt: -1200 });
    await change(cleaned.id, { status: 'expired', cancelled_at: null });

    const expired = (await list({ status: 'expired' }).expect(200)).body;
    expect(expired.data.map((row: Row) => [row.orderId, row.status])).toEqual([
      [stale.id, 'expired'],
      [cleaned.id, 'expired'],
    ]);
    expect(expired.meta.total).toBe(2);
    expect(await idsOf({ status: 'pending_payment' })).toEqual([]);
    expect(await idsOf({ status: 'pending' })).toEqual([open.id]);
    expect(await idsOf({ status: 'paid' })).toEqual([paid.id]);
    expect((await get(stale.id).expect(200)).body.data.status).toBe('expired');
  });

  it('finds part of a booking code or a name, whatever the case and accents', async () => {
    const an = await h.placeOrder(GUEST, 'paid');
    await change(an.id, { contact_name: 'Nguyễn Đức Ân' });
    const other = await h.placeOrder(GUEST, 'paid');
    for (const q of [an.bookingCode, an.bookingCode.slice(1, 9).toLowerCase(), 'duc an', 'NGUYỄN'])
      expect(await idsOf({ q })).toEqual([an.id]);
    expect(await idsOf({ q: 'test customer' })).toEqual([other.id]);
    // Not wildcards.
    expect(await idsOf({ q: '%' })).toEqual([]);
    await list({ q: '  ' }).expect(400);
  });

  it('sorts by amount and never repeats or skips an order across pages', async () => {
    const placed = [];
    for (const seats of [1, 1, 1, 2]) placed.push(await h.placeOrder(GUEST, 'paid', { seats }));
    const pages = [1, 2].map((page) => idsOf({ sort: 'totalAmount:desc', limit: 2, page }));
    const ids = (await Promise.all(pages)).flat();
    expect(ids[0]).toBe(placed[3]!.id);
    expect([...ids].sort()).toEqual(placed.map((order) => order.id).sort());
    await list({ sort: 'contactEmail:asc' }).expect(400);
  });

  it('uses the same number of queries for one order and for many', async () => {
    let queries = 0;
    const count = () => void queries++;
    const measure = async () => {
      queries = 0;
      await list().expect(200);
      return queries;
    };
    await h.placeOrder(GUEST, 'paid');
    db.on('query', count);
    try {
      const one = await measure();
      for (let i = 0; i < 4; i++) await h.placeOrder(GUEST, 'paid', { seats: 2 });
      expect(await measure()).toBe(one);
    } finally {
      db.removeListener('query', count);
    }
  });
});

describe('GET /admin/orders/:id', () => {
  it('shows a partly used order with only the end of each ticket code', async () => {
    const order = await h.placeOrder(GUEST, 'paid', { seats: 2, email: 'nguyenan@gmail.com' });
    const codes = await h.issueTickets(order.id, order.seatIds);
    const staff = await signInAs(db, 'staff', cinemaId);
    const now = db.raw('clock_timestamp()');
    await db('tickets')
      .where({ seat_id: order.seatIds[0] })
      .update({ checked_in_at: now, checked_in_by: staff.id });
    await change(order.id, {
      concessions_collected_at: db.raw("clock_timestamp()+interval '1 second'"),
      concessions_collected_by: manager.id,
    });

    const res = await get(order.id).expect(200);
    const { data } = res.body;
    expect(data).toMatchObject({
      orderId: order.id,
      customerEmailMasked: 'n***@gmail.com',
      roomName: 'Room',
      seatCount: 2,
      concessionCount: 0,
      concessionsCollectedAt: expect.any(String),
      concessionsCollectedBy: manager.fullName,
      cancelledAt: null,
      refunds: [],
    });
    expect(data.items).toHaveLength(2);
    expect(data.items[0]).toMatchObject({ kind: 'seat', seatId: order.seatIds[0], quantity: 1 });
    expect(data.tickets).toEqual([
      {
        ticketId: expect.any(String),
        ticketCodeSuffix: codes[0]!.slice(-4),
        seatLabel: data.items[0].label,
        status: 'checked_in',
        checkedInAt: expect.any(String),
        checkedInBy: staff.fullName,
      },
      {
        ticketId: expect.any(String),
        ticketCodeSuffix: codes[1]!.slice(-4),
        seatLabel: data.items[1].label,
        status: 'issued',
        checkedInAt: null,
        checkedInBy: null,
      },
    ]);
    expect(data.timeline.map((e: { type: string; by: string | null }) => [e.type, e.by])).toEqual([
      ['created', null],
      ['confirmed', null],
      ['paid', null],
      ['ticket_checked_in', staff.fullName],
      ['concessions_collected', manager.fullName],
    ]);
    for (const secret of [...codes, 'nguyenan@']) expect(res.text).not.toContain(secret);
  });

  it('shows both refunds of a cancelled order without the bank account', async () => {
    const order = await h.placeOrder(GUEST, 'paid');
    await h.issueTickets(order.id, order.seatIds);
    const now = db.raw('clock_timestamp()');
    await change(order.id, { status: 'cancelled', cancelled_at: now });
    await db('order_seats').where({ order_id: order.id }).update({ released_at: now });
    const eventId = randomUUID();
    await db('payment_events').insert({
      event_id: eventId,
      payment_id: randomUUID(),
      order_id: order.id,
      fingerprint: 'a'.repeat(64),
      status: 'succeeded',
      amount: 80000,
      currency: 'VND',
      occurred_at: now,
      outcome: 'refund_pending',
      reason: 'additional_payment',
    });
    const refund = { order_id: order.id, cinema_id: cinemaId };
    await db('refunds').insert({
      ...refund,
      ...account,
      source: 'cancellation',
      status: 'requested',
      amount: 64000,
      percent: 80,
    });
    await db('refunds').insert({
      ...refund,
      ...account,
      source: 'late_payment',
      payment_event_id: eventId,
      status: 'succeeded',
      amount: 80000,
      percent: 100,
      transaction_ref: 'FT123',
      processed_by: manager.id,
      completed_at: db.raw("clock_timestamp() + interval '1 second'"),
    });

    const res = await get(order.id).expect(200);
    const { data } = res.body;
    expect(data).toMatchObject({ status: 'cancelled', cancelledAt: expect.any(String) });
    expect(data.tickets).toMatchObject([{ status: 'cancelled' }]);
    expect(data.refunds).toEqual([
      { refundId: expect.any(String), source: 'late_payment', status: 'succeeded', amount: 80000 },
      { refundId: expect.any(String), source: 'cancellation', status: 'requested', amount: 64000 },
    ]);
    expect(
      data.timeline.slice(3).map((e: { type: string; by: string | null }) => [e.type, e.by]),
    ).toEqual([
      ['cancelled', null],
      ['refund_requested', null],
      ['refund_requested', null],
      ['refund_completed', manager.fullName],
    ]);
    expect(res.text).not.toContain(account.account_number);
  });
});

describe('access', () => {
  it('keeps a manager in their cinema, whatever cinemaId they send', async () => {
    const order = await h.placeOrder(GUEST, 'paid');
    const elsewhere = makeCinemaRow();
    await db('cinemas').insert(elsewhere);
    const other = await signInAs(db, 'manager', elsewhere.id);
    expect(await idsOf({}, other.authorization)).toEqual([]);
    expect(await idsOf({ cinemaId }, other.authorization)).toEqual([]);
    for (const res of [
      await get(order.id, other.authorization).expect(404),
      await get(randomUUID()).expect(404),
    ])
      expect(res.body.code).toBe('ORDER.NOT_FOUND');

    const admin = await signInAs(db, 'admin');
    expect(await idsOf({}, admin.authorization)).toEqual([order.id]);
    expect(await idsOf({ cinemaId }, admin.authorization)).toEqual([order.id]);
    expect(await idsOf({ cinemaId: elsewhere.id }, admin.authorization)).toEqual([]);
    await get(order.id, admin.authorization).expect(200);
  });

  it('refuses staff, customers and anonymous callers', async () => {
    const { id } = await h.placeOrder(GUEST, 'paid');
    const staff = await signInAs(db, 'staff', cinemaId);
    const customer = await signInAs(db, 'customer');
    for (const { authorization } of [staff, customer]) {
      await list({}, authorization).expect(403);
      await get(id, authorization).expect(403);
    }
    await request(app).get(BASE).expect(401);
    await request(app).get(`${BASE}/${id}`).expect(401);
  });
});
