import type { Knex } from 'knex';
import { MAX_TICKETS_PER_ORDER } from '@repo/contracts';
import type { IssuedSeat, OrderTickets } from '@/modules/orders';
import type { TicketsRepository } from '../model/tickets.repository';
import { TicketIssuanceError } from '../tickets.errors';
import { generateTicketCode, parseScannedInput } from './ticket-code';
import type { TicketHolders, TicketScreenings } from './tickets.ports';
import {
  decideVerification,
  ticketStatus,
  type TicketVerification,
  type VerifierScope,
} from './tickets.policy';

/** A fresh code collides with odds near 2^-80; a few rounds cover a skipped insert. */
const ISSUE_ROUNDS = 5;

export class TicketsService implements OrderTickets {
  constructor(
    private readonly tickets: TicketsRepository,
    private readonly holders?: TicketHolders,
    private readonly screenings?: TicketScreenings,
  ) {}

  forOrder(trx: Knex.Transaction, orderId: string) {
    return this.tickets.forOrder(trx, orderId);
  }

  forOrders(trx: Knex.Transaction, orderIds: readonly string[]) {
    return this.tickets.forOrders(trx, orderIds);
  }

  /**
   * One ticket per physical seat, inside the caller's transaction, which has locked the order.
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

    let issued = await this.tickets.forOrder(trx, orderId);
    for (let round = 0; round < ISSUE_ROUNDS; round++) {
      const present = new Set(issued.map((ticket) => ticket.seatId));
      const missing = wanted.filter((id) => !present.has(id));
      if (!missing.length) break;
      await this.tickets.insertMissing(
        trx,
        orderId,
        missing.map((seatId) => ({ seatId, code: generateTicketCode() })),
      );
      issued = await this.tickets.forOrder(trx, orderId);
    }

    const bySeat = new Map(issued.map((ticket) => [ticket.seatId, ticket]));
    const result = wanted.map((id) => bySeat.get(id));
    if (result.some((ticket) => !ticket) || issued.length !== wanted.length)
      throw new TicketIssuanceError('Incomplete ticket issuance');
    return result as IssuedSeat[];
  }

  /**
   * Reads what a scanned or typed value points to, for the person checking it. Never writes:
   * checking a ticket does not check it in.
   */
  async verify(
    trx: Knex.Transaction,
    raw: string,
    scope: VerifierScope,
  ): Promise<TicketVerification> {
    if (!this.holders || !this.screenings) throw new Error('Ticket verification is not wired');
    const input = parseScannedInput(raw);
    if (input.kind === 'invalid') return { result: 'invalid_format' };
    if (input.kind !== 'ticket') return { result: 'not_a_ticket', kind: input.kind };

    const stored = await this.tickets.findByCode(trx, input.code);
    if (!stored) return { result: 'not_found' };
    const holder = (await this.holders.describe(trx, [stored.orderId])).get(stored.orderId);
    const screening = holder && (await this.screenings.findById(trx, holder.showtimeId));
    const seat = holder?.seats.find((line) => line.seatId === stored.seatId);
    if (!holder || !screening || !seat) return { result: 'not_found' };

    return decideVerification(
      {
        ticketId: stored.ticketId,
        orderId: stored.orderId,
        showtimeId: holder.showtimeId,
        seatLabel: seat.seatLabel,
        seatTypeCode: seat.seatTypeCode,
        maxOccupancy: seat.maxOccupancy,
        status: ticketStatus(holder, seat),
        issuedAt: stored.issuedAt.toISOString(),
      },
      screening.cinemaId,
      scope,
    );
  }
}
