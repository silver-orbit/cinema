import {
  MAX_GRID_ROWS,
  MAX_GRID_COLS,
  MAX_LAYOUT_SEATS,
  seatTypeCodeSchema,
} from '@repo/contracts';
import { pageQuerySchema, type PageQuery } from '@/common/requests';
import { paginatedResponseSchema, successResponseSchema } from '@/common/responses';
import { z } from '@/openapi/zod';
import {
  buildSeatCode,
  LAYOUT_STATUSES,
  SEAT_STATUSES,
  type Layout,
  type LayoutSummary,
} from '../model/layout.model';

const seat = z.object({
  x: z
    .int()
    .min(0)
    .max(MAX_GRID_COLS - 1),
  y: z
    .int()
    .min(0)
    .max(MAX_GRID_ROWS - 1),
  seatTypeCode: seatTypeCodeSchema,
});
const expectedDraftId = z.uuid().toLowerCase();
const expectedUpdatedAt = z.iso.datetime({ precision: 3 });
export const deleteDraftQuery = z.object({ expectedDraftId, expectedUpdatedAt });
export type DeleteDraftQuery = z.infer<typeof deleteDraftQuery>;
export const publishBody = deleteDraftQuery.openapi('PublishLayoutDraftRequest');
export type PublishBody = z.infer<typeof publishBody>;
export const copyBody = z
  .object({ sourceLayoutId: z.uuid().toLowerCase() })
  .openapi('CopyLayoutDraftRequest');
export type CopyBody = z.infer<typeof copyBody>;
export const listLayoutsQuery = pageQuerySchema;
export type ListLayoutsQuery = PageQuery;
export const draftBody = z
  .object({
    expectedDraftId: expectedDraftId.nullable(),
    expectedUpdatedAt: expectedUpdatedAt.nullable(),
    gridRows: z.int().min(1).max(MAX_GRID_ROWS),
    gridCols: z.int().min(1).max(MAX_GRID_COLS),
    seats: z.array(seat).max(MAX_LAYOUT_SEATS),
  })
  .refine((body) => (body.expectedDraftId === null) === (body.expectedUpdatedAt === null), {
    path: ['expectedUpdatedAt'],
    message: 'Provide both draft fields or set both to null.',
  })
  .openapi('SaveLayoutDraftRequest');
export type DraftBody = z.infer<typeof draftBody>;

export const layoutSummary = z
  .object({
    id: z.uuid(),
    roomId: z.uuid(),
    version: z.int(),
    status: z.enum(LAYOUT_STATUSES),
    publishedAt: z.iso.datetime().nullable(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
    gridRows: z.int(),
    gridCols: z.int(),
    seatCount: z.int(),
    capacity: z.int(),
  })
  .openapi('RoomLayoutSummary');

const layout = layoutSummary
  .extend({
    seats: z.array(
      seat.extend({
        id: z.uuid(),
        width: z.int(),
        maxOccupancy: z.int(),
        rowLabel: z.string(),
        columnNumber: z.int(),
        seatCode: z.string(),
        status: z.enum(SEAT_STATUSES),
      }),
    ),
  })
  .openapi('RoomLayout');

export const layoutResponse = successResponseSchema(layout, 'RoomLayoutResponse');
export const layoutPageResponse = paginatedResponseSchema(layoutSummary, 'RoomLayoutPage');
export type LayoutPageResponse = z.infer<typeof layoutPageResponse>;
export const draftResponse = successResponseSchema(
  z.object({ draft: layout.nullable() }),
  'RoomLayoutDraftResponse',
);

export function toLayoutSummaryDto(value: LayoutSummary): z.infer<typeof layoutSummary> {
  return {
    id: value.id,
    roomId: value.roomId,
    version: value.version,
    status: value.status,
    publishedAt: value.publishedAt?.toISOString() ?? null,
    createdAt: value.createdAt.toISOString(),
    updatedAt: value.updatedAt.toISOString(),
    gridRows: value.gridRows,
    gridCols: value.gridCols,
    seatCount: value.seatCount,
    capacity: value.capacity,
  };
}

export function toLayoutDto(value: Layout): z.infer<typeof layout> {
  return {
    ...toLayoutSummaryDto(value),
    seats: value.seats.map(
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
        seatCode: buildSeatCode(rowLabel, columnNumber),
      }),
    ),
  };
}
