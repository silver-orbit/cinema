import { AccessTokenService } from '@/common/auth';
import { TicketHoldersReader } from '@/modules/orders/model/ticket-holders.reader';
import { createTicketsModule } from '@/modules/tickets';
import type { Role } from '@repo/contracts';
import { useTestDb } from '@test/support/database';
import { makeCinemaRow } from '@test/support/factories/cinemas';
import { seedPaidOrder } from '@test/support/factories/orders';
import { makeUserRow } from '@test/support/factories/users';
import { createTestApp, testConfig } from '@test/support/helpers';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeEach, describe, expect, it, onTestFinished } from 'vitest';

const { db } = useTestDb();
const { issuance } = createTicketsModule(db, new TicketHoldersReader());
const BASE = '/api/v1/admin/tickets';
const UNKNOWN_CODE = 'ZZZZZZZZZZZZZZZZ';

type Paid = Awaited<ReturnType<typeof seedPaidOrder>>;
type Issued = { ticketId: string; ticketCode: string; seatId: string };
let app: ReturnType<typeof createTestApp>;
let order: Paid;
let tickets: Issued[];
let staff: Awaited<ReturnType<typeof employee>>;

/** A signed-in account with a live session. */
async function employee(role: Role, cinemaId?: string) {
  const user = makeUserRow();
  await db('users').insert({
    ...user,
    role,
    ...(role !== 'admin' && role !== 'customer' && { cinema_id: cinemaId }),
  });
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
  const jwt = await new AccessTokenService(testConfig().auth.jwt).issue({
    userId: user.id,
    sessionId,
    role,
    cinemaId,
  });
  return { id: user.id, fullName: user.full_name, authorization: `Bearer ${jwt}` };
}

/** Moves the screening so it starts this many minutes from now and runs 90 minutes. */
async function startsIn(minutes: number) {
  await db.raw(
    `UPDATE showtimes SET start_at = t.s, end_at = t.s + interval '90 minutes',
       blocked_until = t.s + interval '105 minutes', sales_close_at = t.s
     FROM (SELECT date_trunc('minute', now()) + make_interval(mins => ?) AS s) t WHERE id = ?`,
    [minutes, order.showtimeId],
  );
}

const verify = (body: object, auth = staff.authorization) =>
  request(app).post(`${BASE}/verify`).set('authorization', auth).send(body);
const checkIn = (id: string, body: object = {}, auth = staff.authorization) =>
  request(app).post(`${BASE}/${id}/check-in`).set('authorization', auth).send(body);
const stored = (id: string) =>
  db('tickets').where({ id }).first<{
    checked_in_at: Date | null;
    checked_in_by: string | null;
  }>('checked_in_at', 'checked_in_by');

beforeEach(async () => {
  // A fresh app per test, so in-memory rate limits never carry over.
  app = createTestApp({ db });
  order = await seedPaidOrder(db, 1);
  tickets = await db.transaction((trx) =>
    issuance.issueForOrder(trx, order.orderId, order.seatIds),
  );
  staff = await employee('staff', order.cinemaId);
  await startsIn(30);
});

describe('POST /admin/tickets/verify', () => {
  it('shows a valid ticket without its full code, the order or the guest, and writes nothing', async () => {
    const { ticketId, ticketCode } = tickets[0]!;
    const res = await verify({
      code: ` ${ticketCode.slice(0, 8).toLowerCase()}-${ticketCode.slice(8)} `,
      showtimeId: order.showtimeId,
    }).expect(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.data).toEqual({
      result: 'valid',
      ticket: {
        ticketId,
        ticketCodeSuffix: ticketCode.slice(-4),
        seatLabel: 'A1',
        seatTypeCode: 'COUPLE',
        maxOccupancy: 2,
        screening: {
          showtimeId: order.showtimeId,
          movieTitle: 'Movie',
          cinemaName: 'Cinema',
          roomName: 'Room',
          startAt: expect.any(String),
        },
      },
      checkedInAt: null,
    });
    for (const secret of [ticketCode, order.orderId, order.order.bookingCode, 'guest@example.com'])
      expect(res.text).not.toContain(secret);
    expect(await stored(ticketId)).toEqual({ checked_in_at: null, checked_in_by: null });
  });

  it('answers unknown, malformed and other-cinema codes the same', async () => {
    const elsewhere = makeCinemaRow();
    await db('cinemas').insert(elsewhere);
    const other = await employee('staff', elsewhere.id);
    const answers = [
      await verify({ code: UNKNOWN_CODE }).expect(200),
      await verify({ code: 'not a code' }).expect(200),
      await verify({ code: tickets[0]!.ticketCode }, other.authorization).expect(200),
    ];
    for (const res of answers)
      expect(res.body.data).toEqual({ result: 'not_found', ticket: null, checkedInAt: null });
  });

  it('tells a booking code from a ticket', async () => {
    const res = await verify({ code: order.order.bookingCode }).expect(200);
    expect(res.body.data).toEqual({ result: 'not_a_ticket', ticket: null, checkedInAt: null });
  });

  it('reports a used ticket with the first scan time', async () => {
    const { ticketId, ticketCode } = tickets[0]!;
    const first = await checkIn(ticketId).expect(200);
    const res = await verify({ code: ticketCode }).expect(200);
    expect(res.body.data).toMatchObject({
      result: 'already_used',
      ticket: { ticketId },
      checkedInAt: first.body.data.checkedInAt,
    });
  });

  it('reports the wrong screening, too early, ended and cancelled with the ticket', async () => {
    const { ticketId, ticketCode: code } = tickets[0]!;
    const expectResult = async (result: string, body: object = {}) =>
      expect((await verify({ code, ...body }).expect(200)).body.data).toMatchObject({
        result,
        ticket: { ticketId },
        checkedInAt: null,
      });
    await expectResult('wrong_showtime', { showtimeId: randomUUID() });
    await startsIn(65);
    await expectResult('too_early');
    await startsIn(-95);
    await expectResult('ended');
    await db('orders')
      .where({ id: order.orderId })
      .update({ status: 'cancelled', cancelled_at: db.fn.now() });
    await expectResult('cancelled');
  });

  it('rejects an empty, too long or unexpected body', async () => {
    for (const body of [
      { code: '' },
      { code: 'A'.repeat(65) },
      { code: UNKNOWN_CODE, cinemaId: order.cinemaId },
      { code: UNKNOWN_CODE, showtimeId: 'x' },
    ])
      await verify(body).expect(400);
  });
});

describe('POST /admin/tickets/:id/check-in', () => {
  it('lets each ticket of the order in on its own, once', async () => {
    const [first, second] = tickets as [Issued, Issued];
    const res = await checkIn(first.ticketId, { showtimeId: order.showtimeId }).expect(200);
    const row = await stored(first.ticketId);
    expect(res.body.data).toEqual({
      ticketId: first.ticketId,
      status: 'checked_in',
      checkedInAt: row!.checked_in_at!.toISOString(),
      checkedInBy: { id: staff.id, fullName: staff.fullName },
    });
    expect(row!.checked_in_by).toBe(staff.id);
    expect((await stored(second.ticketId))!.checked_in_at).toBeNull();

    const again = await checkIn(first.ticketId).expect(409);
    expect(again.body.code).toBe('TICKET.ALREADY_USED');
    expect(await stored(first.ticketId)).toEqual(row);
    await checkIn(second.ticketId).expect(200);
  });

  it('lets only one of two scanners in', async () => {
    const colleague = await employee('manager', order.cinemaId);
    const { ticketId } = tickets[0]!;
    // Hold the row so both requests pass their checks and meet at the update.
    const holding = await openTransaction();
    await holding('tickets').where({ id: ticketId }).forUpdate().first('id');
    const scans = [checkIn(ticketId), checkIn(ticketId, {}, colleague.authorization)].map((req) =>
      req.then((res) => res),
    );
    await waitForLocks(2);
    await holding.rollback();
    const results = await Promise.all(scans);
    expect(results.map((res) => res.status).sort()).toEqual([200, 409]);
    const winner = results.find((res) => res.status === 200)!;
    expect((await stored(ticketId))!.checked_in_by).toBe(winner.body.data.checkedInBy.id);
  });

  it('waits for a cancellation in progress and then refuses the ticket', async () => {
    const { ticketId } = tickets[0]!;
    const cancelling = await openTransaction();
    await cancelling('orders').where({ id: order.orderId }).forUpdate().first('id');
    const scan = checkIn(ticketId).then((res) => res);
    await waitForLocks(1);
    await cancelling('orders')
      .where({ id: order.orderId })
      .update({ status: 'cancelled', cancelled_at: db.fn.now() });
    await cancelling.commit();
    const res = await scan;
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('TICKET.CANCELLED');
    expect((await stored(ticketId))!.checked_in_at).toBeNull();
  });

  it('checks the conditions again whatever an earlier scan said', async () => {
    const { ticketId, ticketCode } = tickets[0]!;
    expect((await verify({ code: ticketCode })).body.data.result).toBe('valid');
    const refused = async (status: number, code: string, body: object = {}) =>
      expect((await checkIn(ticketId, body).expect(status)).body.code).toBe(code);
    await refused(422, 'TICKET.WRONG_SHOWTIME', { showtimeId: randomUUID() });
    await startsIn(65);
    await refused(422, 'TICKET.OUTSIDE_CHECK_IN_WINDOW');
    await startsIn(-95);
    await refused(422, 'TICKET.OUTSIDE_CHECK_IN_WINDOW');
    await db('order_seats').where({ order_id: order.orderId }).update({ released_at: db.fn.now() });
    await refused(409, 'TICKET.CANCELLED');
    expect((await stored(ticketId))!.checked_in_at).toBeNull();
  });

  it('answers 404 for an unknown ticket and for staff of another cinema', async () => {
    const elsewhere = makeCinemaRow();
    await db('cinemas').insert(elsewhere);
    const other = await employee('staff', elsewhere.id);
    const { ticketId } = tickets[0]!;
    for (const res of [
      await checkIn(randomUUID()).expect(404),
      await checkIn(ticketId, {}, other.authorization).expect(404),
    ])
      expect(res.body.code).toBe('TICKET.NOT_FOUND');
    expect((await stored(ticketId))!.checked_in_at).toBeNull();
  });
});

describe('access', () => {
  it('allows an admin at any cinema, and refuses customers and anonymous callers', async () => {
    const admin = await employee('admin');
    const customer = await employee('customer');
    const { ticketId, ticketCode: code } = tickets[0]!;
    await request(app).post(`${BASE}/verify`).send({ code }).expect(401);
    await request(app).post(`${BASE}/${ticketId}/check-in`).send({}).expect(401);
    await verify({ code }, customer.authorization).expect(403);
    await checkIn(ticketId, {}, customer.authorization).expect(403);
    await checkIn(ticketId, {}, admin.authorization).expect(200);
  });

  it('limits scans per staff account', async () => {
    for (let i = 0; i < 120; i++) await verify({ code: UNKNOWN_CODE }).expect(200);
    await verify({ code: UNKNOWN_CODE }).expect(429);
    const colleague = await employee('staff', order.cinemaId);
    await verify({ code: UNKNOWN_CODE }, colleague.authorization).expect(200);
  });
});

/** Rolled back when the test ends, so a failed test never leaves rows locked for the next one. */
async function openTransaction() {
  const trx = await db.transaction();
  onTestFinished(async () => {
    if (!trx.isCompleted()) await trx.rollback();
  });
  return trx;
}

/** Waits until this many statements on orders or tickets of this database are blocked by a lock. */
async function waitForLocks(count: number) {
  for (let i = 0; i < 100; i++) {
    const { rows } = await db.raw<{ rows: { n: string }[] }>(
      `SELECT count(*) AS n FROM pg_stat_activity
       WHERE wait_event_type = 'Lock' AND datname = current_database()
         AND (query ILIKE '%tickets%' OR query ILIKE '%orders%')
         AND pid <> pg_backend_pid()`,
    );
    if (Number(rows[0]!.n) >= count) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('No request reached the lock');
}
