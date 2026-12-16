export type SeatType = {
  code: string;
  name: string;
  /** Grid cells occupied by one sellable seat. */
  width: number;
  /** Number of guests, independent of grid width. */
  maxOccupancy: number;
  createdAt: Date;
  updatedAt: Date;
};

export const SEAT_TYPE_MIN_DIMENSION = 1;
export const SEAT_TYPE_MAX_DIMENSION = 4;

export const SEAT_TYPE_SORT_FIELDS = [
  'code',
  'name',
  'width',
  'maxOccupancy',
  'createdAt',
] as const;
export type SeatTypeSortField = (typeof SEAT_TYPE_SORT_FIELDS)[number];

/** Fields an admin may update; `code` is immutable after creation. */
export const SEAT_TYPE_EDITABLE_FIELDS = [
  'name',
  'width',
  'maxOccupancy',
] as const satisfies readonly (keyof SeatType)[];
export type SeatTypeEditableField = (typeof SEAT_TYPE_EDITABLE_FIELDS)[number];

export type SeatTypeEditableValues = Pick<SeatType, SeatTypeEditableField>;
export type NewSeatType = Pick<SeatType, 'code'> & SeatTypeEditableValues;
export type SeatTypeChanges = Partial<SeatTypeEditableValues>;

export type ListSeatTypesParams = {
  page: number;
  limit: number;
  q?: string;
  width?: number;
  maxOccupancy?: number;
  sort: `${SeatTypeSortField}:${'asc' | 'desc'}`[];
};
