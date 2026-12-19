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

export type OnSaleScreeningDate = {
  cinemaId: string;
  showDate: string;
};

export interface SeatShowtimeUsage {
  /** Locks non-cancelled screenings of the layout that have not ended yet, in `id` asc order. */
  lockActiveShowtimeIdsByLayout(
    trx: Knex.Transaction,
    layoutId: string,
    now: Date,
  ): Promise<string[]>;

  /** Returns distinct (cinemaId, showDate) pairs for published screenings on sale using `layoutId`. */
  onSaleScreeningDatesByLayout(
    trx: Knex.Transaction,
    layoutId: string,
    now: Date,
  ): Promise<OnSaleScreeningDate[]>;
}

/** Pricing-coverage port implemented by pricing to guard seat activation. */
export interface SeatPricingCoverage {
  /**
   * Acquires the price-coverage lock and checks that `seatTypeCode` has an effective base price
   * (including 0 and chain-wide fallback) for every screening returned by `readScreenings`.
   */
  ensureSeatTypePriced(
    trx: Knex.Transaction,
    seatTypeCode: string,
    readScreenings: () => Promise<readonly OnSaleScreeningDate[]>,
  ): Promise<boolean>;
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
