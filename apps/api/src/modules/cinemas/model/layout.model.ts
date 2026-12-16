import type { SeatType } from './seat-types.model';

export const LAYOUT_STATUSES = ['draft', 'published', 'retired'] as const;
export type LayoutStatus = (typeof LAYOUT_STATUSES)[number];

export type RoomLayout = {
  id: string;
  roomId: string;
  version: number;
  gridRows: number;
  gridCols: number;
  status: LayoutStatus;
  publishedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export const SEAT_STATUSES = ['active', 'inactive'] as const;
export type SeatStatus = (typeof SEAT_STATUSES)[number];

export type Seat = {
  id: string;
  layoutId: string;
  seatTypeCode: string;
  x: number;
  y: number;
  rowLabel: string;
  columnNumber: number;
  status: SeatStatus;
  createdAt: Date;
  updatedAt: Date;
};

export type PublishedLayout = {
  layoutId: string;
  version: number;
  seatCount: number;
  capacity: number;
};

export type DraftSeat = Pick<Seat, 'x' | 'y' | 'seatTypeCode'>;
export type DraftInput = Pick<RoomLayout, 'gridRows' | 'gridCols'> & { seats: DraftSeat[] };
export type LabelledSeat = DraftSeat & Pick<Seat, 'rowLabel' | 'columnNumber'>;
export type LayoutSeat = LabelledSeat &
  Pick<Seat, 'id' | 'status'> &
  Pick<SeatType, 'width' | 'maxOccupancy'>;
export type Layout = Omit<RoomLayout, 'createdAt' | 'updatedAt'> & { seats: LayoutSeat[] };
