import type { Knex } from 'knex';
import { MAX_TICKETS_PER_ORDER } from '@repo/contracts';
import type { IssuedSeat, OrderTickets } from '@/modules/orders';
import type { TicketsRepository } from '../model/tickets.repository';
import { TicketIssuanceError } from '../tickets.errors';
import { generateTicketCode } from './ticket-code';
import type { TicketHolders } from './tickets.ports';
import { canIssue } from './tickets.policy';

/** Issues and reads the tickets of an order. Checking a ticket lives in TicketVerificationService. */
export class TicketsService implements OrderTickets {
  constructor(
    private readonly tickets: TicketsRepository,
    private readonly holders: TicketHolders,
  ) {}

  forOrder(trx: Knex.Transaction, orderId: string) {
    return this.tickets.forOrder(trx, orderId);
  }

  /**
   * One ticket per physical seat, inside the caller's transaction, which has locked the order.
   * Only a paid order with no released seat gets tickets, and only for exactly its seats.
   * Repeating it, even concurrently, returns the codes already saved. Throws when a seat is
   * still without a ticket, so the caller's transaction rolls back.
   */
  async issueForOrder(
    trx: Knex.Transaction,
    orderId: string,
    seatIds: readonly string[],
  ): Promise<IssuedSeat[]> {
    const wanted = [...new Set(seatIds)];
    if (!wanted.length || wanted.length !== seatIds.length || wanted.length > MAX_TICKETS_PER_ORDER)
      throw new TicketIssuanceError('Expected 1 to 8 distinct seats');
    const holder = (await this.holders.describe(trx, [orderId])).get(orderId);
    if (!holder || !canIssue(holder, wanted))
      throw new TicketIssuanceError('Order is not paid or the seats do not match');

    // ON CONFLICT skips seats that already have a ticket; reading back returns the saved codes.
    await this.tickets.insertMissing(
      trx,
      orderId,
      wanted.map((seatId) => ({ seatId, code: generateTicketCode() })),
    );
    const bySeat = new Map(
      (await this.tickets.forOrder(trx, orderId)).map((ticket) => [ticket.seatId, ticket]),
    );
    const result: IssuedSeat[] = [];
    for (const id of wanted) {
      const ticket = bySeat.get(id);
      if (!ticket) throw new TicketIssuanceError('Incomplete ticket issuance');
      result.push(ticket);
    }
    if (bySeat.size !== wanted.length) throw new TicketIssuanceError('Incomplete ticket issuance');
    return result;
  }
}
