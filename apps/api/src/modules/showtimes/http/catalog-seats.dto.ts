import { successResponseSchema } from '@/common/responses';
import { seatBaseSchema, toSeatBaseDto, type ScreeningSeatInventory } from '@/modules/cinemas';
import { z } from '@/openapi/zod';
import { SEAT_AVAILABILITIES } from '@repo/contracts';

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
      ...toSeatBaseDto(seat),
      availability: seat.availability,
    })),
  };
}
