import {
  SEAT_AVAILABILITIES,
  SEAT_STATUSES,
  type SeatAvailability,
  type SeatStatus,
} from '@repo/contracts';
import type { CinemaStatus } from './cinemas.model';
import type { RoomStatus } from './rooms.model';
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

export { SEAT_AVAILABILITIES, SEAT_STATUSES, type SeatAvailability, type SeatStatus };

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
export type LayoutSummary = RoomLayout & Pick<PublishedLayout, 'seatCount' | 'capacity'>;
export type Layout = LayoutSummary & { seats: LayoutSeat[] };

export type DraftExpectation = {
  expectedDraftId: string | null;
  expectedUpdatedAt: string | null;
};

export type ListLayoutsParams = {
  roomId: string;
  page: number;
  limit: number;
};

export type ScreeningSeat = LayoutSeat & {
  availability: SeatAvailability;
};

export type ScreeningSeatInventory = {
  showtimeId: string;
  layoutId: string;
  version: number;
  gridRows: number;
  gridCols: number;
  capacity: number;
  seats: ScreeningSeat[];
};

export type SeatWithScope = Seat &
  Pick<SeatType, 'width' | 'maxOccupancy'> & {
    roomId: string;
    cinemaId: string;
    cinemaStatus: CinemaStatus;
    roomStatus: RoomStatus;
    layoutStatus: LayoutStatus;
  };

export type SeatStatusChanges = Pick<Seat, 'status'>;
export type SeatWithDetails = Seat & Pick<SeatType, 'width' | 'maxOccupancy'>;

export function buildSeatCode(rowLabel: string, columnNumber: number) {
  return rowLabel + String(columnNumber).padStart(2, '0');
}
