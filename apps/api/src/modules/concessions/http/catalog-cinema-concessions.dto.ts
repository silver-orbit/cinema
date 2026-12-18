import { CONCESSION_TYPES } from '@repo/contracts';
import { pageQuerySchema } from '@/common/requests';
import { paginatedResponseSchema } from '@/common/responses';
import { z } from '@/openapi/zod';
import type { PublicCinemaConcession } from '../model/concessions.model';

export const listPublicCinemaConcessionsQuerySchema = pageQuerySchema.extend({
  type: z.enum(CONCESSION_TYPES).optional(),
});
export type ListPublicCinemaConcessionsQuery = z.infer<
  typeof listPublicCinemaConcessionsQuerySchema
>;

const publicCinemaConcessionDtoSchema = z
  .object({
    id: z.uuid(),
    type: z.enum(CONCESSION_TYPES),
    code: z.string(),
    name: z.string(),
    description: z.string().nullable(),
    imageUrl: z.string().nullable(),
    effectivePrice: z.int().describe('Effective selling price in VND (0 is valid).'),
  })
  .openapi('PublicCinemaConcession');
export type PublicCinemaConcessionDto = z.infer<typeof publicCinemaConcessionDtoSchema>;

export const publicCinemaConcessionPageResponseSchema = paginatedResponseSchema(
  publicCinemaConcessionDtoSchema,
  'PublicCinemaConcessionPage',
);
export type PublicCinemaConcessionPageResponse = z.infer<
  typeof publicCinemaConcessionPageResponseSchema
>;

/** Whitelists the public cinema concession catalog fields. */
export function toPublicCinemaConcessionDto(
  concession: PublicCinemaConcession,
): PublicCinemaConcessionDto {
  return {
    id: concession.id,
    type: concession.type,
    code: concession.code,
    name: concession.name,
    description: concession.description,
    imageUrl: concession.imageUrl,
    effectivePrice: concession.effectivePrice,
  };
}
