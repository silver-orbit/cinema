import { seatTypeCodeSchema } from '@repo/contracts';
import { pageQuerySchema, sortQuerySchema } from '@/common/requests';
import { paginatedResponseSchema, successResponseSchema } from '@/common/responses';
import { z } from '@/openapi/zod';
import {
  SEAT_TYPE_MAX_DIMENSION,
  SEAT_TYPE_MIN_DIMENSION,
  SEAT_TYPE_SORT_FIELDS,
  type SeatType,
} from '../model/seat-types.model';

const noNul = (value: string) => !value.includes('\0');

/** Trimmed, non-empty and free of NUL, which PostgreSQL text rejects. */
const text = (max: number) =>
  z.string().trim().min(1).max(max).refine(noNul, 'Must not contain a NUL character');

const dimensionSchema = z.int().min(SEAT_TYPE_MIN_DIMENSION).max(SEAT_TYPE_MAX_DIMENSION);

const queryDimensionSchema = z.coerce
  .number()
  .int()
  .min(SEAT_TYPE_MIN_DIMENSION)
  .max(SEAT_TYPE_MAX_DIMENSION);

const editableSeatTypeFields = {
  name: text(100),
  width: dimensionSchema.describe('Grid cells occupied by one sellable seat (1–4).'),
  maxOccupancy: dimensionSchema.describe('Maximum number of guests for one seat (1–4).'),
};

export const seatTypeParamsSchema = z.object({
  code: seatTypeCodeSchema,
});

export const createSeatTypeBodySchema = z
  .object({
    code: seatTypeCodeSchema.describe(
      'Immutable identifier normalized to upper case (e.g. STANDARD, VIP, COUPLE).',
    ),
    ...editableSeatTypeFields,
  })
  .openapi('CreateSeatTypeRequest');
export type CreateSeatTypeBody = z.infer<typeof createSeatTypeBodySchema>;

/** `code` is excluded so the primary key stays immutable; unknown keys are stripped. */
export const updateSeatTypeBodySchema = z
  .object(editableSeatTypeFields)
  .partial()
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    message: 'Send at least one field',
  })
  .openapi('UpdateSeatTypeRequest');
export type UpdateSeatTypeBody = z.infer<typeof updateSeatTypeBodySchema>;

export const listSeatTypesQuerySchema = pageQuerySchema.extend({
  q: text(100).optional().describe('Matches code or name.'),
  width: queryDimensionSchema.optional(),
  maxOccupancy: queryDimensionSchema.optional(),
  sort: sortQuerySchema(SEAT_TYPE_SORT_FIELDS, ['code:asc']),
});
export type ListSeatTypesQuery = z.infer<typeof listSeatTypesQuerySchema>;

const seatTypeDtoSchema = z
  .object({
    code: z.string(),
    name: z.string(),
    width: z.int(),
    maxOccupancy: z.int(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .openapi('SeatType');
export type SeatTypeDto = z.infer<typeof seatTypeDtoSchema>;

export const seatTypeResponseSchema = successResponseSchema(seatTypeDtoSchema, 'SeatTypeResponse');
export const seatTypePageResponseSchema = paginatedResponseSchema(
  seatTypeDtoSchema,
  'SeatTypePage',
);
export type SeatTypeResponse = z.infer<typeof seatTypeResponseSchema>;
export type SeatTypePageResponse = z.infer<typeof seatTypePageResponseSchema>;

/** Whitelists the response fields. */
export function toSeatTypeDto(seatType: SeatType): SeatTypeDto {
  return {
    code: seatType.code,
    name: seatType.name,
    width: seatType.width,
    maxOccupancy: seatType.maxOccupancy,
    createdAt: seatType.createdAt.toISOString(),
    updatedAt: seatType.updatedAt.toISOString(),
  };
}
