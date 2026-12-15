import type { Dimension, Experience } from '@/common/screening-format';

export const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;
export type Weekday = (typeof WEEKDAYS)[number];

export type PriceList = {
  id: string;
  /** Null provides chain-wide defaults for each component. */
  cinemaId: string | null;
  name: string;
  /** Inclusive business dates (YYYY-MM-DD). */
  validFrom: string;
  validTo: string | null;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
};

export type SeatPrice = {
  priceListId: string;
  seatTypeCode: string;
  amount: number;
};

export type DimensionSurcharge = {
  priceListId: string;
  dimension: Dimension;
  amount: number;
};

export type ExperienceSurcharge = {
  priceListId: string;
  experience: Experience;
  amount: number;
};

export type WeekdaySurcharge = {
  priceListId: string;
  /** ISO weekday, Monday = 1. */
  weekday: Weekday;
  amount: number;
};

export type PriceListDetail = PriceList & {
  seatPrices: SeatPrice[];
  dimensionSurcharges: DimensionSurcharge[];
  experienceSurcharges: ExperienceSurcharge[];
  weekdaySurcharges: WeekdaySurcharge[];
};
