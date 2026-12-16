import { EXPERIENCES } from '@repo/contracts';
import { pageQuerySchema, sortQuerySchema } from '@/common/requests';
import { paginatedResponseSchema, successResponseSchema } from '@/common/responses';
import { z } from '@/openapi/zod';
import { ROOM_SORT_FIELDS, ROOM_STATUSES } from '../model/rooms.model';
import type { RoomDetails } from '../services/rooms.service';

const noNul = (value: string) => !value.includes('\0');

/** Trimmed, non-empty and free of NUL, which PostgreSQL text rejects. */
const text = (max: number) =>
  z.string().trim().min(1).max(max).refine(noNul, 'Must not contain a NUL character');

const experiencesSchema = z
  .array(z.enum(EXPERIENCES))
  .min(1)
  .refine((items) => new Set(items).size === items.length, 'Experiences must be unique');

const roomFields = {
  code: text(50),
  name: text(200),
  experiences: experiencesSchema,
  supports3D: z.boolean(),
};

const roomFieldsSchema = z.object(roomFields);

/** Unknown keys, status, cinemaId and ids are dropped. New rooms always start in draft. */
export const createRoomBodySchema = roomFieldsSchema
  .extend({
    experiences: experiencesSchema.default(['STANDARD']),
    supports3D: z.boolean().default(false),
  })
  .openapi('CreateRoomRequest');
export type CreateRoomBody = z.infer<typeof createRoomBodySchema>;

/** Missing fields are kept; cinemaId is never accepted; status follows allowed transitions. */
export const updateRoomBodySchema = roomFieldsSchema
  .partial()
  .extend({
    status: z.enum(ROOM_STATUSES).optional(),
  })
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    message: 'Send at least one field',
  })
  .openapi('UpdateRoomRequest');
export type UpdateRoomBody = z.infer<typeof updateRoomBodySchema>;

export const listRoomsQuerySchema = pageQuerySchema.extend({
  q: text(100).optional().describe('Matches room code or name.'),
  status: z.enum(ROOM_STATUSES).optional(),
  experience: z.enum(EXPERIENCES).optional(),
  supports3D: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .openapi({ type: 'boolean' })
    .optional(),
  sort: sortQuerySchema(ROOM_SORT_FIELDS, ['createdAt:desc']),
});
export type ListRoomsQuery = z.infer<typeof listRoomsQuerySchema>;

const publishedLayoutSummarySchema = z
  .object({
    layoutId: z.uuid(),
    version: z.int(),
    seatCount: z.int(),
    capacity: z.int(),
  })
  .openapi('RoomPublishedLayout');

const roomDtoSchema = z
  .object({
    id: z.uuid(),
    cinemaId: z.uuid(),
    code: z.string(),
    name: z.string(),
    experiences: z.array(z.enum(EXPERIENCES)),
    supports3D: z.boolean(),
    status: z.enum(ROOM_STATUSES),
    sellable: z.boolean(),
    publishedLayout: publishedLayoutSummarySchema.nullable(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .openapi('Room');
export type RoomDto = z.infer<typeof roomDtoSchema>;

export const roomResponseSchema = successResponseSchema(roomDtoSchema, 'RoomResponse');
export const roomPageResponseSchema = paginatedResponseSchema(roomDtoSchema, 'RoomPage');
export type RoomResponse = z.infer<typeof roomResponseSchema>;
export type RoomPageResponse = z.infer<typeof roomPageResponseSchema>;

/** Whitelists the response fields. */
export function toRoomDto(room: RoomDetails): RoomDto {
  return {
    id: room.id,
    cinemaId: room.cinemaId,
    code: room.code,
    name: room.name,
    experiences: [...room.experiences],
    supports3D: room.supports3D,
    status: room.status,
    sellable: room.sellable,
    publishedLayout: room.publishedLayout
      ? {
          layoutId: room.publishedLayout.layoutId,
          version: room.publishedLayout.version,
          seatCount: room.publishedLayout.seatCount,
          capacity: room.publishedLayout.capacity,
        }
      : null,
    createdAt: room.createdAt.toISOString(),
    updatedAt: room.updatedAt.toISOString(),
  };
}
