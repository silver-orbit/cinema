import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { TicketHoldersReader } from '@/modules/orders/model/ticket-holders.reader';
import { createShowtimesModule } from '@/modules/showtimes';
import { createTicketsModule } from '@/modules/tickets';
import { TicketsRepository } from '@/modules/tickets/model/tickets.repository';
import { formatTicketCode } from '@/modules/tickets/services/ticket-code';
import { TicketVerificationService } from '@/modules/tickets/services/ticket-verification.service';
import type { VerifierScope } from '@/modules/tickets/services/tickets.policy';
import { TicketStaffReader } from '@/modules/users/model/ticket-staff.reader';
import { useTestDb } from '@test/support/database';
import { seedPaidOrder } from '@test/support/factories/orders';

const { db } = useTestDb();
const holders = new TicketHoldersReader();
const { issuance } = createTicketsModule(db, holders);
// The fixture's screening starts in 2099; the door is open at this time.
const verification = new TicketVerificationService(
  db,
  new TicketsRepository(),
  holders,
  createShowtimesModule(db).screenings,
  new TicketStaffReader(),
  () => new Date('2099-01-01T11:30:00Z'),
);

const issue = (orderId: string, seatIds: string[]) =>
  db.transaction((trx) => issuance.issueForOrder(trx, orderId, seatIds));
const rows = (orderId: string) => db('tickets').where({ order_id: orderId }).orderBy('seat_id');
const verify = (raw: string, scope: VerifierScope) => verification.verify(raw, scope);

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
