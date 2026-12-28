import { attendancePageResponseSchema } from '@/modules/tickets/http/attendance.dto';
import { useTestDb } from '@test/support/database';
import { makeCinemaRow } from '@test/support/factories/cinemas';
import {
  createHistoryFixture,
  type HistoryFixture,
  type HistoryOrderKind,
} from '@test/support/factories/history';
import { signInAs } from '@test/support/factories/sessions';
import { createTestApp } from '@test/support/helpers';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeEach, expect, it } from 'vitest';

const { db } = useTestDb();
const app = createTestApp({ db });
let h: HistoryFixture;
let showtimeId: string;
let staff: Awaited<ReturnType<typeof signInAs>>;

/** An order with these seats, all ticketed. */
async function book(name: string, labels: string[], kind: HistoryOrderKind = 'paid') {
  const guest = { guestSessionHash: randomUUID().replaceAll('-', '').repeat(2) };
  const order = await h.placeOrder(guest, kind, { seats: labels.length, email: 'who@example.com' });
  await db('orders').where({ id: order.id }).update({ contact_name: name });
  for (const [i, seat_label] of labels.entries())
    await db('order_seats')
      .where({ order_id: order.id, seat_id: order.seatIds[i] })
      .update({ seat_label });
  const codes = await h.issueTickets(order.id, order.seatIds);
  return { ...order, codes };
}
const scan = (orderId: string, seatId: string) =>
  db('tickets')
    .where({ order_id: orderId, seat_id: seatId })
    .update({ checked_in_at: db.raw('clock_timestamp()'), checked_in_by: staff.id });

const get = (query: object = {}, auth = staff.authorization, id = showtimeId) =>
  request(app)
    .get(`/api/v1/admin/showtimes/${id}/attendance`)
    .set('authorization', auth)
    .query(query);
async function list(query: object = {}) {
  const body = attendancePageResponseSchema.parse((await get(query).expect(200)).body);
  return { ...body, seats: body.data.map((row) => row.seatLabel) };
}

beforeEach(async () => {
  h = await createHistoryFixture(db);
  showtimeId = h.fixture.order.showtimeId;
  staff = await signInAs(db, 'staff', h.fixture.order.cinemaId);
});

it('lists one row per ticket in seat order without private data', async () => {
  const an = await book('Nguyễn Văn An', ['A10', 'A2']);
  const hoa = await book('Lê Thị Hoa', ['B1']);
  await scan(an.id, an.seatIds[1]!);

  const res = await get().expect(200);
  expect(res.headers['cache-control']).toBe('no-store');
  expect(res.body.data).toMatchObject([
    { seatLabel: 'A2', status: 'checked_in', checkedInAt: expect.any(String) },
    { seatLabel: 'A10', status: 'not_checked_in', checkedInAt: null },
    { seatLabel: 'B1', customerName: 'Lê Thị Hoa', seatTypeCode: 'COUPLE' },
  ]);
  expect(res.body.data[0].bookingCodeSuffix).toBe(an.bookingCode.slice(-4));
  for (const secret of ['who@example.com', an.bookingCode, hoa.bookingCode, an.id, ...an.codes])
    expect(res.text).not.toContain(secret);
});

it('keeps the summary of the whole screening while filtering, searching and paging', async () => {
  const an = await book('Nguyễn Văn An', ['A1', 'A2', 'A3']);
  await book('Lê Thị Hoa', ['B1']);
  await scan(an.id, an.seatIds[0]!);
  const summary = { totalTickets: 4, checkedIn: 1, notCheckedIn: 3 };

  const cases: [object, string[], number][] = [
    [{}, ['A1', 'A2', 'A3', 'B1'], 4],
    [{ status: 'checked_in' }, ['A1'], 1],
    [{ status: 'not_checked_in' }, ['A2', 'A3', 'B1'], 3],
    [{ q: 'nguyen' }, ['A1', 'A2', 'A3'], 3],
    [{ q: 'b1' }, ['B1'], 1],
    [{ status: 'not_checked_in', limit: 2, page: 2 }, ['B1'], 3],
    [{ page: 9 }, [], 4],
  ];
  for (const [query, seats, total] of cases) {
    const page = await list(query);
    expect(page.seats).toEqual(seats);
    expect(page.meta.total).toBe(total);
    expect(page.summary).toEqual(summary);
  }

  await scan(an.id, an.seatIds[1]!);
  expect((await list()).summary).toEqual({ totalTickets: 4, checkedIn: 2, notCheckedIn: 2 });
});

it('leaves out cancelled orders, released seats and seats still being paid for', async () => {
  await book('Cancelled', ['A1'], 'cancelled');
  await h.placeOrder({ guestSessionHash: 'b'.repeat(64) }, 'pending');
  const released = await book('Released', ['A2']);
  await db('order_seats').where({ order_id: released.id }).update({ released_at: db.fn.now() });
  await book('Stays', ['A3']);
  const page = await list();
  expect(page.seats).toEqual(['A3']);
  expect(page.summary.totalTickets).toBe(1);
});

it('returns an empty list with zero totals before anything is sold', async () => {
  const page = await list();
  expect(page.data).toEqual([]);
  expect(page.summary).toEqual({ totalTickets: 0, checkedIn: 0, notCheckedIn: 0 });
});

it('hides screenings of another cinema, and lets an admin see any', async () => {
  await book('Guest', ['A1']);
  const elsewhere = makeCinemaRow();
  await db('cinemas').insert(elsewhere);
  const other = await signInAs(db, 'manager', elsewhere.id);
  for (const res of [
    await get({}, other.authorization).expect(404),
    await get({}, staff.authorization, randomUUID()).expect(404),
  ])
    expect(res.body.code).toBe('SHOWTIME.NOT_FOUND');
  const admin = await signInAs(db, 'admin');
  expect((await get({}, admin.authorization).expect(200)).body.data).toHaveLength(1);
  const customer = await signInAs(db, 'customer');
  await get({}, customer.authorization).expect(403);
  await request(app).get(`/api/v1/admin/showtimes/${showtimeId}/attendance`).expect(401);
});

it('rejects an unknown status, a long search and an oversized page', async () => {
  for (const query of [{ status: 'used' }, { q: 'a'.repeat(101) }, { limit: 101 }])
    await get(query).expect(400);
});
