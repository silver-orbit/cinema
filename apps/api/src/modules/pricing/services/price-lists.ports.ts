import type { Dimension, Experience } from '@repo/contracts';
import type { Knex } from 'knex';

/** Implemented by the cinemas module, which owns cinemas and seat types. */
export interface PriceListReferences {
  /** Cinemas that exist and are not closed, locked FOR SHARE so they stay that way. */
  lockCinemas(trx: Knex.Transaction, ids: readonly string[]): Promise<Set<string>>;
  /** Seat type codes that exist, locked FOR SHARE until the price rows are written. */
  lockSeatTypeCodes(trx: Knex.Transaction, codes: readonly string[]): Promise<Set<string>>;
}

/** Business dates and cinemas a price list covers; `cinemaId: null` means every cinema. */
export type PriceListCoverage = { cinemaId: string | null; from: string; to: string | null };

export type OnSaleScreening = {
  id: string;
  cinemaId: string;
  showDate: string;
  dimension: Dimension;
  experience: Experience;
  /** Active seat types of the layout the screening sells. */
  seatTypes: { code: string; maxOccupancy: number }[];
};

/** Implemented by the showtimes module. */
export interface OnSaleScreenings {
  /** Published screenings whose sales have not closed, inside any of the coverages. */
  within(
    trx: Knex.Transaction,
    coverages: readonly PriceListCoverage[],
  ): Promise<OnSaleScreening[]>;
}
