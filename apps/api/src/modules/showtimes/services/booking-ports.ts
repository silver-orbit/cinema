import type { Knex } from 'knex';

/** What still holds seats of a screening; anything above zero blocks cancelling it. */
export type ShowtimeBookingClaims = { activeHolds: number; activeOrders: number };

/** Read live order claims after acquiring the screening lock. Pending bills count as holds. */
export interface ShowtimeBookings {
  claims(trx: Knex.Transaction, showtimeId: string): Promise<ShowtimeBookingClaims>;
}
