import type { TicketStatus } from '@repo/contracts';
import type { HolderSeat, TicketHolder } from './tickets.ports';

/**
 * A ticket stays valid while its order is paid and its seat is still held. A cancelled or
 * refunded order, or a released seat, makes it cancelled. `checked_in` needs the check-in
 * record that arrives with door scanning.
 */
export function ticketStatus(holder: TicketHolder, seat: HolderSeat | undefined): TicketStatus {
  if (holder.status !== 'paid' || !holder.paidAt || !seat || seat.released) return 'cancelled';
  return 'issued';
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
  seatLabel: string;
  seatTypeCode: string;
  maxOccupancy: number;
  status: TicketStatus;
  issuedAt: string;
};

export type TicketVerification =
  | { result: 'invalid_format' }
  | { result: 'not_a_ticket'; kind: 'booking' | 'order' }
  | { result: 'not_found' }
  | { result: 'wrong_cinema' }
  | { result: 'cancelled'; ticket: VerifiedTicket }
  | { result: 'wrong_showtime'; ticket: VerifiedTicket }
  | { result: 'valid'; ticket: VerifiedTicket };

/** Checks in this order so staff of another cinema learn nothing about the ticket. */
export function decideVerification(
  ticket: VerifiedTicket,
  cinemaId: string,
  scope: VerifierScope,
): TicketVerification {
  if (scope.cinemaId !== null && scope.cinemaId !== cinemaId) return { result: 'wrong_cinema' };
  if (ticket.status !== 'issued') return { result: 'cancelled', ticket };
  if (scope.showtimeId && scope.showtimeId !== ticket.showtimeId)
    return { result: 'wrong_showtime', ticket };
  return { result: 'valid', ticket };
}
