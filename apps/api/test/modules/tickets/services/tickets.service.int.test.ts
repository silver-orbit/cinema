import { randomUUID } from 'node:crypto';
import { ticketCodeSchema } from '@repo/contracts';
import type { Knex } from 'knex';
import { describe, expect, it } from 'vitest';
import { TicketHoldersReader } from '@/modules/orders/model/ticket-holders.reader';
import { createShowtimesModule } from '@/modules/showtimes';
import { createTicketsModule, formatTicketCode, TicketIssuanceError } from '@/modules/tickets';
import { useTestDb } from '@test/support/database';
import { seedPaidOrder } from '@test/support/factories/orders';

const { db } = useTestDb();
const tickets = createTicketsModule({
  holders: new TicketHoldersReader(),
  screenings: createShowtimesModule(db).screenings,
});

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const issue = (orderId: string, seatIds: string[]) =>
  db.transaction((trx) => tickets.issueForOrder(trx, orderId, seatIds));
const rows = (orderId: string) => db('tickets').where({ order_id: orderId }).orderBy('seat_id');
const verify = (raw: string, scope: Parameters<typeof tickets.verify>[2]) =>
  db.transaction((trx) => tickets.verify(trx, raw, scope));

describe('issueForOrder', () => {
  it('issues one ticket for a couple seat', async () => {
    const single = await seedPaidOrder(db);
    const one = await issue(single.orderId, single.seatIds);
    expect(one).toHaveLength(1);
    expect(ticketCodeSchema.safeParse(one[0]!.ticketCode).success).toBe(true);
  });

  it('issues one ticket per seat for several seats', async () => {
    const many = await seedPaidOrder(db, 2);
    const three = await issue(many.orderId, many.seatIds);
    expect(three.map((t) => t.seatId)).toEqual(many.seatIds);
    expect(new Set(three.map((t) => t.ticketCode)).size).toBe(3);
    expect(await rows(many.orderId)).toHaveLength(3);
  });

  it('returns the saved codes when repeated instead of issuing new ones', async () => {
    const { orderId, seatIds } = await seedPaidOrder(db, 1);
    const first = await issue(orderId, seatIds);
    const again = await issue(orderId, seatIds);
    expect(again).toEqual(first);
    expect(await rows(orderId)).toHaveLength(2);
  });

  it('issues one set when two transactions issue the same order at once', async () => {
    const { orderId, seatIds } = await seedPaidOrder(db, 1);
    // The first holds its rows open; the second waits on the unique keys, then reads them back.
    const slow = db.transaction(async (trx) => {
      const issued = await tickets.issueForOrder(trx, orderId, seatIds);
      await sleep(300);
      return issued;
    });
    await sleep(50);
    const fast = issue(orderId, seatIds);

    const [a, b] = await Promise.all([slow, fast]);
    expect(b).toEqual(a);
    expect(await rows(orderId)).toHaveLength(2);
  });

  it('rolls back every ticket when the caller transaction fails afterwards', async () => {
    const { orderId, seatIds } = await seedPaidOrder(db, 1);
    await expect(
      db.transaction(async (trx) => {
        await tickets.issueForOrder(trx, orderId, seatIds);
        throw new Error('later step failed');
      }),
    ).rejects.toThrow('later step failed');
    expect(await rows(orderId)).toHaveLength(0);
  });

  it('leaves no partial set when a seat is not on the order', async () => {
    const { orderId, seatIds } = await seedPaidOrder(db);
    await expect(issue(orderId, [...seatIds, randomUUID()])).rejects.toThrow();
    expect(await rows(orderId)).toHaveLength(0);
  });

  it.each([[[]], [['a', 'a']], [Array.from({ length: 9 }, () => randomUUID())]])(
    'rejects %j before writing',
    async (seatIds) => {
      const { orderId } = await seedPaidOrder(db);
      await expect(issue(orderId, seatIds)).rejects.toBeInstanceOf(TicketIssuanceError);
      expect(await rows(orderId)).toHaveLength(0);
    },
  );
});

describe('forOrders', () => {
  it('reads tickets of several orders in one call and leaves out orders without tickets', async () => {
    const a = await seedPaidOrder(db, 1);
    const issuedA = await issue(a.orderId, a.seatIds);
    const empty = randomUUID();

    const byOrder = await db.transaction((trx: Knex.Transaction) =>
      tickets.forOrders(trx, [a.orderId, empty, a.orderId]),
    );

    expect([...byOrder.keys()]).toEqual([a.orderId]);
    expect(byOrder.get(a.orderId)).toEqual(
      [...issuedA].sort((x, y) => x.seatId.localeCompare(y.seatId)),
    );
  });
});

describe('verify', () => {
  async function issued() {
    const order = await seedPaidOrder(db);
    const [ticket] = await issue(order.orderId, order.seatIds);
    return { ...order, code: ticket!.ticketCode, ticketId: ticket!.ticketId };
  }

  it('accepts the code typed by hand or scanned, with the seat from the purchase', async () => {
    const { code, cinemaId, showtimeId, orderId, ticketId } = await issued();
    const scope = { cinemaId, showtimeId };

    for (const raw of [code, code.toLowerCase(), formatTicketCode(code), ` ${code} `]) {
      expect(await verify(raw, scope)).toEqual({
        result: 'valid',
        ticket: expect.objectContaining({
          ticketId,
          orderId,
          showtimeId,
          seatLabel: 'A1',
          seatTypeCode: 'COUPLE',
          maxOccupancy: 2,
          status: 'issued',
        }),
      });
    }
  });

  it('separates malformed input, booking codes, order IDs and unknown codes', async () => {
    const { cinemaId, orderId, order } = await issued();
    const bookingCode = order.bookingCode;
    const scope = { cinemaId };
    expect(await verify('not a code', scope)).toEqual({ result: 'invalid_format' });
    expect(await verify(bookingCode, scope)).toEqual({ result: 'not_a_ticket', kind: 'booking' });
    expect(await verify(orderId, scope)).toEqual({ result: 'not_a_ticket', kind: 'order' });
    expect(await verify('ZZZZZZZZZZZZZZZZ', scope)).toEqual({ result: 'not_found' });
  });

  it('tells staff of another cinema nothing, and lets a chain admin through', async () => {
    const { code } = await issued();
    expect(await verify(code, { cinemaId: randomUUID() })).toEqual({ result: 'wrong_cinema' });
    expect((await verify(code, { cinemaId: null })).result).toBe('valid');
  });

  it('flags a ticket for another screening at the same cinema', async () => {
    const { code, cinemaId } = await issued();
    const res = await verify(code, { cinemaId, showtimeId: randomUUID() });
    expect(res.result).toBe('wrong_showtime');
  });

  it('reports cancelled when the seat was released', async () => {
    const released = await issued();
    await db('order_seats')
      .where({ order_id: released.orderId })
      .update({ released_at: db.fn.now() });
    expect(await verify(released.code, { cinemaId: released.cinemaId })).toMatchObject({
      result: 'cancelled',
      ticket: { status: 'cancelled' },
    });
  });

  it('reports cancelled when the order was cancelled', async () => {
    const cancelled = await issued();
    await db('orders')
      .where({ id: cancelled.orderId })
      .update({ status: 'cancelled', cancelled_at: db.fn.now() });
    expect((await verify(cancelled.code, { cinemaId: cancelled.cinemaId })).result).toBe(
      'cancelled',
    );
  });

  it('never writes: verifying does not check the ticket in or touch the order', async () => {
    const { code, cinemaId, orderId } = await issued();
    const before = {
      ticket: await rows(orderId),
      order: await db('orders').where({ id: orderId }).first('status', 'version', 'updated_at'),
    };
    await verify(code, { cinemaId });
    await verify(code, { cinemaId: randomUUID() });
    expect(await rows(orderId)).toEqual(before.ticket);
    expect(
      await db('orders').where({ id: orderId }).first('status', 'version', 'updated_at'),
    ).toEqual(before.order);
  });
});
