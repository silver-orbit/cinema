import { pageQuerySchema } from '@/common/requests';
import { paginatedResponseSchema, successResponseSchema } from '@/common/responses';
import { z } from '@/openapi/zod';
import { COMBO_MAX_PRICE, COMBO_STATUSES, type CinemaComboOffering } from '../model/combos.model';

export const listCinemaCombosQuerySchema = pageQuerySchema;
export type ListCinemaCombosQuery = z.infer<typeof listCinemaCombosQuerySchema>;

const priceOverrideSchema = z
  .int()
  .min(0)
  .max(COMBO_MAX_PRICE)
  .nullable()
  .describe(
    'Cinema-specific price in VND (integer >= 0; 0 is valid; null inherits catalog price).',
  );

/** Unknown keys are stripped. PUT replaces both active and priceOverride idempotently. */
export const upsertCinemaComboBodySchema = z
  .object({
    active: z.boolean().describe('Whether this combo is available for sale at this cinema.'),
    priceOverride: priceOverrideSchema,
  })
  .openapi('UpsertCinemaComboRequest');
export type UpsertCinemaComboBody = z.infer<typeof upsertCinemaComboBodySchema>;

const cinemaComboDtoSchema = z
  .object({
    cinemaId: z.uuid(),
    comboId: z.uuid(),
    code: z.string(),
    name: z.string(),
    description: z.string().nullable(),
    imageUrl: z.string().nullable(),
    catalogPrice: z.int(),
    priceOverride: z.int().nullable(),
    effectivePrice: z.int(),
    active: z.boolean(),
    comboStatus: z.enum(COMBO_STATUSES),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .openapi('CinemaCombo');
export type CinemaComboDto = z.infer<typeof cinemaComboDtoSchema>;

export const cinemaComboResponseSchema = successResponseSchema(
  cinemaComboDtoSchema,
  'CinemaComboResponse',
);
export const cinemaComboPageResponseSchema = paginatedResponseSchema(
  cinemaComboDtoSchema,
  'CinemaComboPage',
);
export type CinemaComboResponse = z.infer<typeof cinemaComboResponseSchema>;
export type CinemaComboPageResponse = z.infer<typeof cinemaComboPageResponseSchema>;

/** Whitelists the cinema combo offering response fields. */
export function toCinemaComboDto(offering: CinemaComboOffering): CinemaComboDto {
  return {
    cinemaId: offering.cinemaId,
    comboId: offering.comboId,
    code: offering.code,
    name: offering.name,
    description: offering.description,
    imageUrl: offering.imageUrl,
    catalogPrice: offering.catalogPrice,
    priceOverride: offering.priceOverride,
    effectivePrice: offering.effectivePrice,
    active: offering.active,
    comboStatus: offering.comboStatus,
    createdAt: offering.createdAt.toISOString(),
    updatedAt: offering.updatedAt.toISOString(),
  };
}
