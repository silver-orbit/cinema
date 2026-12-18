import type { Knex } from 'knex';

export type PublicScreening = {
  id: string;
  layoutId: string;
};

/** Reads public screening visibility and locked layout using showtimes catalog rules. */
export interface PublicScreeningReader {
  findPublicById(
    trx: Knex.Transaction,
    showtimeId: string,
    now: Date,
  ): Promise<PublicScreening | undefined>;
}

export interface SeatShowtimeUsage {
  /** Locks non-cancelled screenings of the layout that have not ended yet, in `id` asc order. */
  lockActiveShowtimeIdsByLayout(
    trx: Knex.Transaction,
    layoutId: string,
    now: Date,
  ): Promise<string[]>;
}

export const SEAT_CLAIM_STATUSES = ['held', 'sold'] as const;
export type SeatClaimStatus = (typeof SEAT_CLAIM_STATUSES)[number];

/** Batch seat-claim port implemented by orders for inventory and seat-status checks. */
export interface OrderSeatClaims {
  /** Returns active claims (`held` or `sold`) keyed by `seatId` for one screening. */
  byShowtimeSeats(
    trx: Knex.Transaction,
    showtimeId: string,
    seatIds: readonly string[],
    now: Date,
  ): Promise<Map<string, SeatClaimStatus>>;

  /** Returns `seatIds` that have an active hold or unreleased paid ticket in `showtimeIds`. */
  claimedSeatIdsInShowtimes(
    trx: Knex.Transaction,
    showtimeIds: readonly string[],
    seatIds: readonly string[],
    now: Date,
  ): Promise<Set<string>>;
}
