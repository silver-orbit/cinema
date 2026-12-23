import { randomUUID } from 'node:crypto';
import { ticketCodeSchema } from '@repo/contracts';
import { describe, expect, it } from 'vitest';
import { TicketHoldersReader } from '@/modules/orders/model/ticket-holders.reader';
import { createShowtimesModule } from '@/modules/showtimes';
import { createTicketsModule } from '@/modules/tickets';
import { TicketIssuanceError } from '@/modules/tickets/tickets.errors';
import { useTestDb } from '@test/support/database';
import { createOrderFixture, seedCheckout, seedPaidOrder } from '@test/support/factories/orders';

const { db } = useTestDb();
const { issuance: tickets } = createTicketsModule({
  holders: new TicketHoldersReader(),
  screenings: createShowtimesModule(db).screenings,
});

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const issue = (orderId: string, seatIds: string[]) =>
  db.transaction((trx) => tickets.issueForOrder(trx, orderId, seatIds));
const rows = (orderId: string) => db('tickets').where({ order_id: orderId }).orderBy('seat_id');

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
    await expect(issue(orderId, [...seatIds, randomUUID()])).rejects.toBeInstanceOf(
      TicketIssuanceError,
    );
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

  it('refuses an order that is not paid', async () => {
    const { order } = await createOrderFixture(db);
    const orderId = await seedCheckout(db, order, 'pending');
    await expect(
      issue(
        orderId,
        order.seats.map((seat) => seat.seatId),
      ),
    ).rejects.toBeInstanceOf(TicketIssuanceError);
    expect(await rows(orderId)).toHaveLength(0);
  });

  it('refuses a cancelled order whose seats were released', async () => {
    const { orderId, seatIds } = await seedPaidOrder(db, 1);
    await db('orders')
      .where({ id: orderId })
      .update({ status: 'cancelled', cancelled_at: db.fn.now() });
    await db('order_seats').where({ order_id: orderId }).update({ released_at: db.fn.now() });
    await expect(issue(orderId, seatIds)).rejects.toBeInstanceOf(TicketIssuanceError);
    expect(await rows(orderId)).toHaveLength(0);
  });

  it('refuses part of the seats of an order', async () => {
    const { orderId, seatIds } = await seedPaidOrder(db, 2);
    await expect(issue(orderId, [seatIds[0]!])).rejects.toBeInstanceOf(TicketIssuanceError);
    expect(await rows(orderId)).toHaveLength(0);
  });

  it('refuses a released seat on an otherwise paid order', async () => {
    const { orderId, seatIds } = await seedPaidOrder(db, 1);
    await db('order_seats')
      .where({ order_id: orderId, seat_id: seatIds[1]! })
      .update({ released_at: db.fn.now() });
    await expect(issue(orderId, seatIds)).rejects.toBeInstanceOf(TicketIssuanceError);
    expect(await rows(orderId)).toHaveLength(0);
  });
});
