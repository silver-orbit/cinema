import { successResponseSchema } from '@/common/responses';
import { z } from '@/openapi/zod';
import { SEAT_STATUSES } from '@repo/contracts';
import { buildSeatCode, type LayoutSeat, type SeatWithDetails } from '../model/layout.model';

export const updateSeatStatusBodySchema = z
  .strictObject({
    status: z.enum(SEAT_STATUSES),
  })
  .openapi('UpdateSeatStatusRequest');
export type UpdateSeatStatusBody = z.infer<typeof updateSeatStatusBodySchema>;

export const seatBaseSchema = z.object({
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

export function toSeatBaseDto(seat: LayoutSeat): z.infer<typeof seatBaseSchema> {
  return {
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
  };
}

export function toSeatDto(seat: SeatWithDetails): SeatDto {
  return {
    ...toSeatBaseDto(seat),
    layoutId: seat.layoutId,
    createdAt: seat.createdAt.toISOString(),
    updatedAt: seat.updatedAt.toISOString(),
  };
}
