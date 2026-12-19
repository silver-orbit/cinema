import { SEAT_AVAILABILITIES, SEAT_STATUSES } from '@repo/contracts';
import { successResponseSchema } from '@/common/responses';
import { z } from '@/openapi/zod';
import {
  buildSeatCode,
  type ScreeningSeatInventory,
  type SeatWithDetails,
} from '../model/layout.model';

export const updateSeatStatusBodySchema = z
  .strictObject({
    status: z.enum(SEAT_STATUSES),
  })
  .openapi('UpdateSeatStatusRequest');
export type UpdateSeatStatusBody = z.infer<typeof updateSeatStatusBodySchema>;

const seatBaseSchema = z.object({
  id: z.uuid(),
  x: z.int(),
  y: z.int(),
  width: z.int(),
  maxOccupancy: z.int(),
  seatTypeCode: z.string(),
  rowLabel: z.string(),
  columnNumber: z.int(),
  seatCode: z.string(),
  status: z.enum(SEAT_STATUSES),
});

export const seatDtoSchema = seatBaseSchema
  .extend({
    layoutId: z.uuid(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .openapi('Seat');
export type SeatDto = z.infer<typeof seatDtoSchema>;

export const seatResponseSchema = successResponseSchema(seatDtoSchema, 'SeatResponse');
export type SeatResponse = z.infer<typeof seatResponseSchema>;

export const screeningSeatDtoSchema = seatBaseSchema
  .extend({
    availability: z.enum(SEAT_AVAILABILITIES),
  })
  .openapi('ScreeningSeat');

export const screeningSeatInventorySchema = z
  .object({
    showtimeId: z.uuid(),
    layoutId: z.uuid(),
    version: z.int(),
    gridRows: z.int(),
    gridCols: z.int(),
    capacity: z.int(),
    seats: z.array(screeningSeatDtoSchema),
  })
  .openapi('ScreeningSeatInventory');
export type ScreeningSeatInventoryDto = z.infer<typeof screeningSeatInventorySchema>;

export const screeningSeatInventoryResponseSchema = successResponseSchema(
  screeningSeatInventorySchema,
  'ScreeningSeatInventoryResponse',
);
export type ScreeningSeatInventoryResponse = z.infer<typeof screeningSeatInventoryResponseSchema>;

export function toSeatDto(seat: SeatWithDetails): SeatDto {
  return {
    id: seat.id,
    layoutId: seat.layoutId,
    x: seat.x,
    y: seat.y,
    width: seat.width,
    maxOccupancy: seat.maxOccupancy,
    seatTypeCode: seat.seatTypeCode,
    rowLabel: seat.rowLabel,
    columnNumber: seat.columnNumber,
    seatCode: buildSeatCode(seat.rowLabel, seat.columnNumber),
    status: seat.status,
    createdAt: seat.createdAt.toISOString(),
    updatedAt: seat.updatedAt.toISOString(),
  };
}

export function toScreeningSeatInventoryDto(
  inventory: ScreeningSeatInventory,
): ScreeningSeatInventoryDto {
  return {
    showtimeId: inventory.showtimeId,
    layoutId: inventory.layoutId,
    version: inventory.version,
    gridRows: inventory.gridRows,
    gridCols: inventory.gridCols,
    capacity: inventory.capacity,
    seats: inventory.seats.map((seat) => ({
      id: seat.id,
      x: seat.x,
      y: seat.y,
      width: seat.width,
      maxOccupancy: seat.maxOccupancy,
      seatTypeCode: seat.seatTypeCode,
      rowLabel: seat.rowLabel,
      columnNumber: seat.columnNumber,
      seatCode: buildSeatCode(seat.rowLabel, seat.columnNumber),
      status: seat.status,
      availability: seat.availability,
    })),
  };
}
