import type { Db } from '@repo/backend/database';
import type { Dimension, Experience } from '@repo/contracts';
import type { Knex } from 'knex';
import type { CatalogFilms, CatalogVenues } from './catalog.ports';

export type ScheduleSeatType = { code: string; maxOccupancy: number };
export type ScheduleRoom = {
  cinemaId: string;
  active: boolean;
  supports3D: boolean;
  experiences: Experience[];
  layoutId: string | null;
  seatTypes: ScheduleSeatType[];
};
export type ScheduleVersion = {
  movieId: string;
  published: boolean;
  active: boolean;
  durationMinutes: number | null;
  dimension: Dimension;
  experience: Experience;
};

export interface ScheduleRooms {
  seatTypesByLayout(
    trx: Knex.Transaction,
    ids: readonly string[],
    publicOnly: boolean,
  ): Promise<Map<string, ScheduleSeatType[]>>;
  lockRooms(
    trx: Knex.Transaction,
    ids: readonly string[],
    cinemaId?: string,
  ): Promise<Map<string, ScheduleRoom>>;
}
export interface ScheduleVersions {
  findVersions(
    trx: Knex.Transaction,
    ids: readonly string[],
  ): Promise<Map<string, ScheduleVersion>>;
  lockVersions(
    trx: Knex.Transaction,
    ids: readonly string[],
  ): Promise<Map<string, ScheduleVersion>>;
}
export type ScreeningPriceInput = Pick<ScheduleVersion, 'dimension' | 'experience'> & {
  cinemaId: string;
  showDate: string;
};
export type ScreeningPrice = {
  seatTypeCode: string;
  maxOccupancy: number;
  amount: number;
  breakdown: {
    base: number;
    dimensionAmount: number;
    experienceAmount: number;
    weekdayAmount: number;
  };
};
export interface SchedulePricing {
  quote(
    trx: Knex.Transaction,
    screening: ScreeningPriceInput,
    seats: readonly ScheduleSeatType[],
  ): Promise<ScreeningPrice[]>;
  coversMany(
    trx: Knex.Transaction,
    screenings: (ScreeningPriceInput & { id: string; layoutId: string })[],
    readSeats: () => Promise<Map<string, ScheduleSeatType[]>>,
  ): Promise<Set<string>>;
}

/**
 * Names shown next to screenings in the admin schedule. Each method takes a batch of IDs, so a page
 * costs a fixed number of queries. Nothing is filtered by visibility: staff see closed rooms too.
 */
export interface ShowtimeLabels {
  venues: Pick<CatalogVenues, 'venues'>;
  films: Pick<CatalogFilms, 'films'>;
  /** Layout version number, keyed by layout id. */
  layoutVersions(db: Db, layoutIds: readonly string[]): Promise<Map<string, number>>;
}

/** What still holds seats of a screening; anything above zero blocks cancelling it. */
export type ShowtimeBookingClaims = { activeHolds: number; activeOrders: number };

/** Read live order claims after acquiring the screening lock. Pending bills count as holds. */
export interface ShowtimeBookings {
  claimsMany(trx: Knex.Transaction, ids: string[]): Promise<Map<string, ShowtimeBookingClaims>>;
}
