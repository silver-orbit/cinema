import type { Knex } from 'knex';
import type { TicketsRepository } from '../model/tickets.repository';
import { parseScannedInput } from './ticket-code';
import type { TicketHolders, TicketScreenings } from './tickets.ports';
import {
  decideVerification,
  ticketStatus,
  type TicketVerification,
  type VerifierScope,
} from './tickets.policy';

/** Checks a scanned or typed code for staff. The check-in API of Sprint 4 extends this class. */
export class TicketVerificationService {
  constructor(
    private readonly tickets: TicketsRepository,
    private readonly holders: TicketHolders,
    private readonly screenings: TicketScreenings,
  ) {}

  /** Reads what the value points to. Never writes: checking a ticket does not check it in. */
  async verify(
    trx: Knex.Transaction,
    raw: string,
    scope: VerifierScope,
  ): Promise<TicketVerification> {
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
