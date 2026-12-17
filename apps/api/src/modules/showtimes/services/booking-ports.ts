import type { Knex } from 'knex';

/** What still holds seats of a screening; anything above zero blocks cancelling it. */
export type ShowtimeBookingClaims = { activeHolds: number; activeOrders: number };

/**
 * Implemented by the booking module (#148, #149). It runs after the screening row is locked
 * FOR UPDATE, so a hold that takes the row FOR SHARE either commits first and is counted here,
 * or waits and then sees the screening cancelled.
 */
export interface ShowtimeBookings {
  claims(trx: Knex.Transaction, showtimeId: string): Promise<ShowtimeBookingClaims>;
}
