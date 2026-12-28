import { databaseNow, type DatabaseClock } from '@/db/clock';
import type { Db } from '@repo/backend/database';
import type { Knex } from 'knex';
import type { StoredTicket, TicketsRepository } from '../model/tickets.repository';
import { TicketException, type TicketErrorCode } from '../tickets.errors';
import { parseScannedInput } from './ticket-code';
import type { TicketHolders, TicketScreenings, TicketStaff } from './tickets.ports';
import {
  decideVerification,
  ticketStatus,
  type TicketCheckResult,
  type TicketVerification,
  type VerifierScope,
} from './tickets.policy';

export type CheckedInTicket = {
  ticketId: string;
  checkedInAt: Date;
  checkedInBy: { id: string; fullName: string };
};

const REFUSALS: Record<Exclude<TicketCheckResult, 'valid'>, [TicketErrorCode, string]> = {
  already_used: ['TICKET.ALREADY_USED', 'This ticket was already used'],
  cancelled: ['TICKET.CANCELLED', 'This ticket is no longer valid'],
  wrong_showtime: ['TICKET.WRONG_SHOWTIME', 'This ticket is for another screening'],
  too_early: ['TICKET.OUTSIDE_CHECK_IN_WINDOW', 'Check-in has not opened yet'],
  ended: ['TICKET.OUTSIDE_CHECK_IN_WINDOW', 'This screening has ended'],
};
const refuse = (result: keyof typeof REFUSALS) => new TicketException(...REFUSALS[result]);
const notFound = () => new TicketException('TICKET.NOT_FOUND', 'Ticket not found');

/** Checks scanned or typed codes for staff, and lets the guest of a valid ticket in once. */
export class TicketVerificationService {
  constructor(
    private readonly db: Db,
    private readonly tickets: TicketsRepository,
    private readonly holders: TicketHolders,
    private readonly screenings: TicketScreenings,
    private readonly staff: TicketStaff,
    private readonly clock: DatabaseClock = databaseNow,
  ) {}

  /** Reads what the value points to. Never writes: checking a ticket does not check it in. */
  verify(raw: string, scope: VerifierScope): Promise<TicketVerification> {
    return this.db.transaction(
      async (trx): Promise<TicketVerification> => {
        const input = parseScannedInput(raw);
        if (input.kind === 'invalid') return { result: 'invalid_format' };
        if (input.kind !== 'ticket') return { result: 'not_a_ticket', kind: input.kind };
        const stored = await this.tickets.findByCode(trx, input.code);
        return stored ? this.decide(trx, stored, scope) : { result: 'not_found' };
      },
      { isolationLevel: 'repeatable read', readOnly: true },
    );
  }

  /**
   * Checks every condition again instead of trusting an earlier scan. The order is locked first, so
   * a cancellation either finishes before this reads it or sees the used ticket afterwards. Two
   * scanners share that lock; the conditional update lets only one of them in.
   */
  checkIn(ticketId: string, scope: VerifierScope, staffId: string): Promise<CheckedInTicket> {
    return this.db.transaction(async (trx) => {
      const stored = await this.tickets.findById(trx, ticketId);
      if (!stored) throw notFound();
      await this.holders.lock(trx, stored.orderId);
      const checked = await this.decide(trx, stored, scope);
      if (!('ticket' in checked)) throw notFound();
      if (checked.result !== 'valid') throw refuse(checked.result);
      const checkedInAt = await this.tickets.checkIn(trx, ticketId, staffId);
      if (!checkedInAt) throw refuse('already_used');
      const fullName = (await this.staff.names(trx, [staffId])).get(staffId);
      if (fullName === undefined) throw new Error('Check-in staff account is missing');
      return { ticketId, checkedInAt, checkedInBy: { id: staffId, fullName } };
    });
  }

  private async decide(trx: Knex.Transaction, stored: StoredTicket, scope: VerifierScope) {
    const holder = (await this.holders.describe(trx, [stored.orderId])).get(stored.orderId);
    const screening = holder && (await this.screenings.findById(trx, holder.showtimeId));
    const seat = holder?.seats.find((line) => line.seatId === stored.seatId);
    if (!holder || !screening || !seat) return { result: 'not_found' as const };
    return decideVerification(
      {
        ticketId: stored.ticketId,
        orderId: stored.orderId,
        showtimeId: holder.showtimeId,
        ticketCode: stored.ticketCode,
        seatLabel: seat.seatLabel,
        seatTypeCode: seat.seatTypeCode,
        maxOccupancy: seat.maxOccupancy,
        status: ticketStatus(holder, seat, stored.checkedInAt),
        issuedAt: stored.issuedAt,
        checkedInAt: stored.checkedInAt,
        movieTitle: holder.movieTitle,
        cinemaName: holder.cinemaName,
        roomName: holder.roomName,
        startAt: screening.startAt,
      },
      screening,
      scope,
      await this.clock(trx),
    );
  }
}
