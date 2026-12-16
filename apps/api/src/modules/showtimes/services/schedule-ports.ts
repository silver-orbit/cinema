import type { Knex } from 'knex';
import type { Dimension, Experience } from '@repo/contracts';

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
  lockRooms(
    trx: Knex.Transaction,
    ids: readonly string[],
    cinemaId?: string,
  ): Promise<Map<string, ScheduleRoom>>;
}
export interface ScheduleVersions {
  lockVersions(
    trx: Knex.Transaction,
    ids: readonly string[],
  ): Promise<Map<string, ScheduleVersion>>;
}
export type ScreeningPriceInput = Pick<ScheduleVersion, 'dimension' | 'experience'> & {
  cinemaId: string;
  showDate: string;
};
export interface SchedulePricing {
  covers(
    trx: Knex.Transaction,
    screening: ScreeningPriceInput,
    seats: readonly ScheduleSeatType[],
  ): Promise<boolean>;
}
