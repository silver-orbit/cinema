import { z } from '@/openapi/zod';
import { successResponseSchema } from '@/common/responses';
import { LAYOUT_STATUSES, SEAT_STATUSES, type Layout } from '../model/layout.model';

const seat = z.object({
  x: z.int().min(0).max(32766),
  y: z.int().min(0).max(32766),
  seatTypeCode: z.string().regex(/^[A-Z][A-Z0-9_]*$/),
});
export const draftBody = z
  .object({
    gridRows: z.int().min(1).max(32767),
    gridCols: z.int().min(1).max(32767),
    seats: z.array(seat),
  })
  .openapi('SaveLayoutDraftRequest');
export type DraftBody = z.infer<typeof draftBody>;
const layout = z
  .object({
    id: z.uuid(),
    roomId: z.uuid(),
    version: z.int(),
    status: z.enum(LAYOUT_STATUSES),
    publishedAt: z.iso.datetime().nullable(),
    gridRows: z.int(),
    gridCols: z.int(),
    seats: z.array(
      seat.extend({
        id: z.uuid(),
        width: z.int(),
        maxOccupancy: z.int(),
        rowLabel: z.string(),
        columnNumber: z.int(),
        status: z.enum(SEAT_STATUSES),
      }),
    ),
  })
  .openapi('RoomLayout');
export const layoutResponse = successResponseSchema(layout, 'RoomLayoutResponse');
export const draftResponse = successResponseSchema(
  z.object({ draft: layout.nullable() }),
  'RoomLayoutDraftResponse',
);
export function toLayoutDto(l: Layout): z.infer<typeof layout> {
  return {
    id: l.id,
    roomId: l.roomId,
    version: l.version,
    status: l.status,
    publishedAt: l.publishedAt?.toISOString() ?? null,
    gridRows: l.gridRows,
    gridCols: l.gridCols,
    seats: l.seats.map(
      ({ id, x, y, width, maxOccupancy, seatTypeCode, rowLabel, columnNumber, status }) => ({
        id,
        x,
        y,
        width,
        maxOccupancy,
        seatTypeCode,
        rowLabel,
        columnNumber,
        status,
      }),
    ),
  };
}
