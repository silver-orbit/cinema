import type { TicketStatus } from '@repo/contracts';
import type { HolderSeat, TicketHolder, TicketScreening } from './tickets.ports';

/** The door opens this long before the start time and closes when the screening ends. */
export const CHECK_IN_OPENS_MINUTES = 60;

/**
 * A ticket stays valid while its order is paid and its seat is still held. A cancelled or
 * refunded order, or a released seat, makes it cancelled even if it was scanned before.
 */
export function ticketStatus(
  holder: TicketHolder,
  seat: HolderSeat | undefined,
  checkedInAt: Date | null,
): TicketStatus {
  if (holder.status !== 'paid' || !holder.paidAt || !seat || seat.released) return 'cancelled';
  return checkedInAt ? 'checked_in' : 'issued';
}

/**
 * Tickets go only to a paid order with no released seat, and only for exactly its seat lines:
 * a subset would leave seats without a ticket, an extra seat is not on the order.
 */
export function canIssue(holder: TicketHolder, seatIds: readonly string[]): boolean {
  if (holder.status !== 'paid' || !holder.paidAt) return false;
  if (holder.seats.some((seat) => seat.released)) return false;
  const lines = new Set(holder.seats.map((seat) => seat.seatId));
  return lines.size === seatIds.length && seatIds.every((id) => lines.has(id));
}

/** Where the person checking the ticket works. `cinemaId: null` is a chain-wide admin. */
export type VerifierScope = { cinemaId: string | null; showtimeId?: string };

export type VerifiedTicket = {
  ticketId: string;
  orderId: string;
  showtimeId: string;
  ticketCode: string;
  seatLabel: string;
  seatTypeCode: string;
  maxOccupancy: number;
  status: TicketStatus;
  issuedAt: Date;
  checkedInAt: Date | null;
  movieTitle: string;
  cinemaName: string;
  roomName: string;
  startAt: Date;
};

/** Outcomes for a ticket of the caller's cinema, so its details may be shown. */
export const TICKET_CHECK_RESULTS = [
  'valid',
  'already_used',
  'cancelled',
  'wrong_showtime',
  'too_early',
  'ended',
] as const;
export type TicketCheckResult = (typeof TICKET_CHECK_RESULTS)[number];
export type TicketCheck = { result: TicketCheckResult; ticket: VerifiedTicket };

export type TicketVerification =
  | { result: 'invalid_format' }
  | { result: 'not_a_ticket'; kind: 'booking' | 'order' }
  | { result: 'not_found' }
  | { result: 'wrong_cinema' }
  | TicketCheck;

/** Checks in this order so staff of another cinema learn nothing about the ticket. */
export function decideVerification(
  ticket: VerifiedTicket,
  screening: TicketScreening,
  scope: VerifierScope,
  now: Date,
): { result: 'wrong_cinema' } | TicketCheck {
  if (scope.cinemaId !== null && scope.cinemaId !== screening.cinemaId)
    return { result: 'wrong_cinema' };
  if (ticket.status === 'cancelled') return { result: 'cancelled', ticket };
  if (ticket.status === 'checked_in') return { result: 'already_used', ticket };
  if (scope.showtimeId && scope.showtimeId !== ticket.showtimeId)
    return { result: 'wrong_showtime', ticket };
  const opensAt = screening.startAt.getTime() - CHECK_IN_OPENS_MINUTES * 60_000;
  if (now.getTime() < opensAt) return { result: 'too_early', ticket };
  if (now >= screening.endAt) return { result: 'ended', ticket };
  return { result: 'valid', ticket };
}
