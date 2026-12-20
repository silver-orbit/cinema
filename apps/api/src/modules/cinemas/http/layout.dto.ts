import { pageQuerySchema, type PageQuery } from '@/common/requests';
import { paginatedResponseSchema, successResponseSchema } from '@/common/responses';
import { z } from '@/openapi/zod';
import {
  MAX_GRID_COLS,
  MAX_GRID_ROWS,
  MAX_LAYOUT_SEATS,
  seatTypeCodeSchema,
} from '@repo/contracts';
import {
  LAYOUT_STATUSES,
  SEAT_STATUSES,
  type Layout,
  type LayoutSummary,
} from '../model/layout.model';
import { toSeatBaseDto } from './seats.dto';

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
export const deleteLayoutDraftQuerySchema = z.object({ expectedDraftId, expectedUpdatedAt });
export type DeleteLayoutDraftQuery = z.infer<typeof deleteLayoutDraftQuerySchema>;
export const publishLayoutDraftBodySchema = deleteLayoutDraftQuerySchema.openapi(
  'PublishLayoutDraftRequest',
);
export type PublishLayoutDraftBody = z.infer<typeof publishLayoutDraftBodySchema>;
export const copyLayoutDraftBodySchema = z
  .object({ sourceLayoutId: z.uuid().toLowerCase() })
  .openapi('CopyLayoutDraftRequest');
export type CopyLayoutDraftBody = z.infer<typeof copyLayoutDraftBodySchema>;
export const listLayoutsQuerySchema = pageQuerySchema;
export type ListLayoutsQuery = PageQuery;
export const saveLayoutDraftBodySchema = z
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
export type SaveLayoutDraftBody = z.infer<typeof saveLayoutDraftBodySchema>;

export const layoutSummaryDtoSchema = z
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

const layout = layoutSummaryDtoSchema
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

export const layoutResponseSchema = successResponseSchema(layout, 'RoomLayoutResponse');
export const layoutPageResponseSchema = paginatedResponseSchema(
  layoutSummaryDtoSchema,
  'RoomLayoutPage',
);
export type LayoutPageResponse = z.infer<typeof layoutPageResponseSchema>;
export const draftResponseSchema = successResponseSchema(
  z.object({ draft: layout.nullable() }),
  'RoomLayoutDraftResponse',
);

export function toLayoutSummaryDto(value: LayoutSummary): z.infer<typeof layoutSummaryDtoSchema> {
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
    seats: value.seats.map(toSeatBaseDto),
  };
}

export type LayoutResponse = z.infer<typeof layoutResponseSchema>;
export type DraftResponse = z.infer<typeof draftResponseSchema>;
