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
