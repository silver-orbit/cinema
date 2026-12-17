import type { Dimension, Experience, Weekday } from '@repo/contracts';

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

/** Parent fields an admin may write. `id` and timestamps are not here. */
export const PRICE_LIST_FIELDS = [
  'cinemaId',
  'name',
  'validFrom',
  'validTo',
  'active',
] as const satisfies readonly (keyof PriceList)[];
export type PriceListField = (typeof PRICE_LIST_FIELDS)[number];

/** The four component groups. Each one is replaced as a whole. */
export const PRICE_COMPONENT_GROUPS = [
  'seatPrices',
  'dimensionSurcharges',
  'experienceSurcharges',
  'weekdaySurcharges',
] as const;
export type PriceComponentGroup = (typeof PRICE_COMPONENT_GROUPS)[number];

/** Rows as a request sends them; the parent ID never comes from a row. */
export type PriceListComponents = {
  seatPrices: Omit<SeatPrice, 'priceListId'>[];
  dimensionSurcharges: Omit<DimensionSurcharge, 'priceListId'>[];
  experienceSurcharges: Omit<ExperienceSurcharge, 'priceListId'>[];
  weekdaySurcharges: Omit<WeekdaySurcharge, 'priceListId'>[];
};

export type NewPriceList = Pick<PriceList, 'cinemaId' | 'name' | 'validFrom' | 'validTo'> &
  Partial<Pick<PriceList, 'active'>> &
  Partial<PriceListComponents>;
export type PriceListFieldChanges = Partial<Pick<PriceList, PriceListField>>;
/** A missing group is kept, a sent group replaces the old rows and `[]` clears it. */
export type PriceListChanges = PriceListFieldChanges & Partial<PriceListComponents>;

export const PRICE_LIST_SCOPES = ['chain', 'cinema'] as const;
export type PriceListScope = (typeof PRICE_LIST_SCOPES)[number];

export type ListPriceListsParams = {
  page: number;
  limit: number;
  cinemaId?: string;
  scope?: PriceListScope;
  active?: boolean;
  /** Lists whose inclusive range contains this business date. */
  date?: string;
};
