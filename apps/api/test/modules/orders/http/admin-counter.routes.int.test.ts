import { TicketHoldersReader } from '@/modules/orders/model/ticket-holders.reader';
import { createTicketsModule } from '@/modules/tickets';
import { useTestDb } from '@test/support/database';
import { makeCinemaRow } from '@test/support/factories/cinemas';
import { moveScreening, seedPaidOrder } from '@test/support/factories/orders';
import { signInAs } from '@test/support/factories/sessions';
import { createTestApp } from '@test/support/helpers';
import { openTransaction, waitForLocks } from '@test/support/locks';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';

const { db } = useTestDb();
const { issuance } = createTicketsModule(db, new TicketHoldersReader());
const BASE = '/api/v1/admin/orders';
const UNKNOWN_CODE = 'ZZZZZZZZZZ';

let app: ReturnType<typeof createTestApp>;
let order: Awaited<ReturnType<typeof seedPaidOrder>>;
let codes: string[];
let ticketIds: string[];
let staff: Awaited<ReturnType<typeof signInAs>>;

const lookup = (bookingCode = order.order.bookingCode, auth = staff.authorization) =>
  request(app).post(`${BASE}/lookup`).set('authorization', auth).send({ bookingCode });
const print = (id = order.orderId, auth = staff.authorization) =>
  request(app).get(`${BASE}/${id}/tickets`).set('authorization', auth);
const collect = (id = order.orderId, auth = staff.authorization) =>
  request(app).post(`${BASE}/${id}/concessions/collect`).set('authorization', auth);
const scan = (ticketId: string) =>
  request(app)
    .post(`/api/v1/admin/tickets/${ticketId}/check-in`)
    .set('authorization', staff.authorization)
    .send({});
const cancelOrder = () =>
  db('orders')
    .where({ id: order.orderId })
    .update({ status: 'cancelled', cancelled_at: db.fn.now() });
const collection = () =>
  db('orders')
    .where({ id: order.orderId })
    .first<{ at: Date | null; by: string | null }>(
      'concessions_collected_at as at',
      'concessions_collected_by as by',
    );

beforeEach(async () => {
  // A fresh app per test, so in-memory rate limits never carry over.
  app = createTestApp({ db });
  order = await seedPaidOrder(db, 1);
  const issued = await db.transaction((trx) =>
    issuance.issueForOrder(trx, order.orderId, order.seatIds),
  );
  codes = issued.map((ticket) => ticket.ticketCode);
  ticketIds = issued.map((ticket) => ticket.ticketId);
  staff = await signInAs(db, 'staff', order.cinemaId);
  await moveScreening(db, order.showtimeId, 30);
});

describe('POST /admin/orders/lookup', () => {
  it('shows the order without the customer or a ticket code', async () => {
    const res = await lookup(` ${order.order.bookingCode.toLowerCase()} `).expect(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.data).toEqual({
      orderId: order.orderId,
      bookingCode: order.order.bookingCode,
      status: 'paid',
      screening: {
        showtimeId: order.showtimeId,
        movieTitle: 'Movie',
        cinemaName: 'Cinema',
        roomName: 'Room',
        startAt: expect.any(String),
      },
      seats: [
        { seatLabel: 'A1', seatTypeCode: 'COUPLE', maxOccupancy: 2, checkedInAt: null },
        { seatLabel: 'B1', seatTypeCode: 'COUPLE', maxOccupancy: 2, checkedInAt: null },
      ],
      concessions: [{ label: 'Cola', quantity: 2 }],
      concessionsCollectedAt: null,
      concessionsCollectedBy: null,
      canPrintTickets: true,
      canCollectConcessions: true,
    });
    for (const secret of ['Test Guest', 'guest@example.com', ...codes])
      expect(res.text).not.toContain(secret);
  });

  it('shows scans and the hand-over, and what can still be done', async () => {
    const done = (await collect().expect(200)).body.data;
    for (const id of ticketIds) await scan(id).expect(200);
    const { data } = (await lookup().expect(200)).body;
    expect(data).toMatchObject({
      concessionsCollectedAt: done.concessionsCollectedAt,
      concessionsCollectedBy: { id: staff.id, fullName: staff.fullName },
      canPrintTickets: false,
      canCollectConcessions: false,
    });
    for (const seat of data.seats) expect(seat.checkedInAt).toEqual(expect.any(String));
  });

  it('shows an order past its deadline as expired before cleanup, with nothing to do', async () => {
    await db('tickets').delete();
    await db('orders')
      .where({ id: order.orderId })
      .update({ status: 'pending_payment', paid_at: null });
    expect((await lookup().expect(200)).body.data).toMatchObject({
      status: 'expired',
      canPrintTickets: false,
      canCollectConcessions: false,
    });
  });

  it('answers an unknown code and an order of another cinema the same', async () => {
    const elsewhere = makeCinemaRow();
    await db('cinemas').insert(elsewhere);
    const other = await signInAs(db, 'staff', elsewhere.id);
    for (const res of [
      await lookup(UNKNOWN_CODE).expect(404),
      await lookup(undefined, other.authorization).expect(404),
      await print(undefined, other.authorization).expect(404),
      await print(randomUUID()).expect(404),
      await collect(undefined, other.authorization).expect(404),
      await collect(randomUUID()).expect(404),
    ])
      expect(res.body.code).toBe('ORDER.NOT_FOUND');
    expect(await collection()).toEqual({ at: null, by: null });
  });

  it('rejects a malformed code and limits lookups per staff account', async () => {
    await lookup('SHORT').expect(400);
    for (let i = 1; i < 60; i++) await lookup(UNKNOWN_CODE).expect(404);
    await lookup().expect(429);
    const colleague = await signInAs(db, 'staff', order.cinemaId);
    await lookup(undefined, colleague.authorization).expect(200);
  });
});

describe('GET /admin/orders/:id/tickets', () => {
  it('returns the same codes every time, and hides the code of a used ticket', async () => {
    const first = await print().expect(200);
    expect(first.headers['cache-control']).toBe('no-store');
    expect(first.body.data).toMatchObject({
      bookingCode: order.order.bookingCode,
      screening: { showtimeId: order.showtimeId },
    });
    const printed = (first.body.data.tickets as { ticketCode: string }[]).map((t) => t.ticketCode);
    expect(printed.sort()).toEqual([...codes].sort());
    expect((await print().expect(200)).body.data).toEqual(first.body.data);

    await scan(ticketIds[0]!).expect(200);
    const { tickets } = (await print().expect(200)).body.data;
    expect(tickets.find((t: { ticketId: string }) => t.ticketId === ticketIds[0])).toMatchObject({
      status: 'checked_in',
      ticketCode: null,
      qrPayload: null,
    });
    expect(tickets.find((t: { ticketId: string }) => t.ticketId === ticketIds[1])).toMatchObject({
      status: 'issued',
      ticketCode: codes[1],
    });
  });

  it('refuses an order that is not paid or has no tickets', async () => {
    await db('tickets').delete();
    expect((await print().expect(409)).body.code).toBe('ORDER.TICKETS_NOT_ISSUED');
    await cancelOrder();
    expect((await print().expect(409)).body.code).toBe('ORDER.INVALID_STATUS');
  });
});

describe('POST /admin/orders/:id/concessions/collect', () => {
  it('records who handed over and when, once', async () => {
    const res = await collect().expect(200);
    const saved = await collection();
    expect(res.body.data).toEqual({
      orderId: order.orderId,
      concessionsCollectedAt: saved!.at!.toISOString(),
      concessionsCollectedBy: { id: staff.id, fullName: staff.fullName },
    });
    expect(saved!.by).toBe(staff.id);
    expect((await collect().expect(409)).body.code).toBe('ORDER.CONCESSIONS_COLLECTED');
    expect(await collection()).toEqual(saved);
  });

  it('lets only one of two counters succeed', async () => {
    const colleague = await signInAs(db, 'manager', order.cinemaId);
    // Hold the order so both requests are in flight together.
    const holding = await openTransaction(db);
    await holding('orders').where({ id: order.orderId }).forUpdate().first('id');
    const requests = [collect(), collect(undefined, colleague.authorization)].map((req) =>
      req.then((res) => res),
    );
    await waitForLocks(db, 2);
    await holding.rollback();
    const results = await Promise.all(requests);
    expect(results.map((res) => res.status).sort()).toEqual([200, 409]);
    const winner = results.find((res) => res.status === 200)!;
    expect((await collection())!.by).toBe(winner.body.data.concessionsCollectedBy.id);
  });

  it('works after the tickets were scanned, and scanning works after it', async () => {
    await scan(ticketIds[0]!).expect(200);
    await collect().expect(200);
    await scan(ticketIds[1]!).expect(200);
  });

  it('opens within 24 hours of the start and closes when the screening ends', async () => {
    const refused = async (status: number, code: string) =>
      expect((await collect().expect(status)).body.code).toBe(code);
    await moveScreening(db, order.showtimeId, 24 * 60 + 2);
    await refused(422, 'ORDER.OUTSIDE_COLLECTION_WINDOW');
    expect((await lookup().expect(200)).body.data.canCollectConcessions).toBe(false);
    await moveScreening(db, order.showtimeId, -95);
    await refused(422, 'ORDER.OUTSIDE_COLLECTION_WINDOW');
    expect(await collection()).toEqual({ at: null, by: null });
    await moveScreening(db, order.showtimeId, 24 * 60 - 2);
    await collect().expect(200);
  });

  it('refuses an order without concessions or not paid', async () => {
    await db('order_concessions').where({ order_id: order.orderId }).delete();
    expect((await collect().expect(422)).body.code).toBe('ORDER.NO_CONCESSIONS');
    await cancelOrder();
    expect((await collect().expect(409)).body.code).toBe('ORDER.INVALID_STATUS');
  });
});

it('allows an admin at any cinema, and refuses customers and anonymous callers', async () => {
  const admin = await signInAs(db, 'admin');
  const customer = await signInAs(db, 'customer');
  for (const call of [lookup, print, collect])
    await call(undefined, customer.authorization).expect(403);
  await request(app).post(`${BASE}/lookup`).send({ bookingCode: UNKNOWN_CODE }).expect(401);
  await request(app).get(`${BASE}/${order.orderId}/tickets`).expect(401);
  await request(app).post(`${BASE}/${order.orderId}/concessions/collect`).expect(401);
  for (const call of [lookup, print, collect])
    await call(undefined, admin.authorization).expect(200);
});
