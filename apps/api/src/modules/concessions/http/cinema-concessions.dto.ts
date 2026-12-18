import { CONCESSION_TYPES } from '@repo/contracts';
import { pageQuerySchema } from '@/common/requests';
import { paginatedResponseSchema, successResponseSchema } from '@/common/responses';
import { z } from '@/openapi/zod';
import {
  CONCESSION_MAX_PRICE,
  CONCESSION_STATUSES,
  type CinemaConcessionOffering,
} from '../model/concessions.model';

export const listCinemaConcessionsQuerySchema = pageQuerySchema;
export type ListCinemaConcessionsQuery = z.infer<typeof listCinemaConcessionsQuerySchema>;

const priceOverrideSchema = z
  .int()
  .min(0)
  .max(CONCESSION_MAX_PRICE)
  .nullable()
  .describe(
    'Cinema-specific price in VND (integer >= 0; 0 is valid; null inherits catalog price).',
  );

/** Unknown keys are stripped. PUT replaces both active and priceOverride idempotently. */
export const upsertCinemaConcessionBodySchema = z
  .object({
    active: z.boolean().describe('Whether this concession is available for sale at this cinema.'),
    priceOverride: priceOverrideSchema,
  })
  .openapi('UpsertCinemaConcessionRequest');
export type UpsertCinemaConcessionBody = z.infer<typeof upsertCinemaConcessionBodySchema>;

const cinemaConcessionDtoSchema = z
  .object({
    cinemaId: z.uuid(),
    concessionId: z.uuid(),
    type: z.enum(CONCESSION_TYPES),
    code: z.string(),
    name: z.string(),
    description: z.string().nullable(),
    imageUrl: z.string().nullable(),
    catalogPrice: z.int(),
    priceOverride: z.int().nullable(),
    effectivePrice: z.int(),
    active: z.boolean(),
    concessionStatus: z.enum(CONCESSION_STATUSES),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .openapi('CinemaConcession');
export type CinemaConcessionDto = z.infer<typeof cinemaConcessionDtoSchema>;

export const cinemaConcessionResponseSchema = successResponseSchema(
  cinemaConcessionDtoSchema,
  'CinemaConcessionResponse',
);
export const cinemaConcessionPageResponseSchema = paginatedResponseSchema(
  cinemaConcessionDtoSchema,
  'CinemaConcessionPage',
);
export type CinemaConcessionResponse = z.infer<typeof cinemaConcessionResponseSchema>;
export type CinemaConcessionPageResponse = z.infer<typeof cinemaConcessionPageResponseSchema>;

/** Whitelists the cinema concession offering response fields. */
export function toCinemaConcessionDto(offering: CinemaConcessionOffering): CinemaConcessionDto {
  return {
    cinemaId: offering.cinemaId,
    concessionId: offering.concessionId,
    type: offering.type,
    code: offering.code,
    name: offering.name,
    description: offering.description,
    imageUrl: offering.imageUrl,
    catalogPrice: offering.catalogPrice,
    priceOverride: offering.priceOverride,
    effectivePrice: offering.effectivePrice,
    active: offering.active,
    concessionStatus: offering.concessionStatus,
    createdAt: offering.createdAt.toISOString(),
    updatedAt: offering.updatedAt.toISOString(),
  };
}
