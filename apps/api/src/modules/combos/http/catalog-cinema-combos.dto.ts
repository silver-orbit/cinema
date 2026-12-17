import { pageQuerySchema } from '@/common/requests';
import { paginatedResponseSchema } from '@/common/responses';
import { z } from '@/openapi/zod';
import type { PublicCinemaCombo } from '../model/combos.model';

export const listPublicCinemaCombosQuerySchema = pageQuerySchema;
export type ListPublicCinemaCombosQuery = z.infer<typeof listPublicCinemaCombosQuerySchema>;

const publicCinemaComboDtoSchema = z
  .object({
    id: z.uuid(),
    code: z.string(),
    name: z.string(),
    description: z.string().nullable(),
    imageUrl: z.string().nullable(),
    effectivePrice: z.int().describe('Effective selling price in VND (0 is valid).'),
  })
  .openapi('PublicCinemaCombo');
export type PublicCinemaComboDto = z.infer<typeof publicCinemaComboDtoSchema>;

export const publicCinemaComboPageResponseSchema = paginatedResponseSchema(
  publicCinemaComboDtoSchema,
  'PublicCinemaComboPage',
);
export type PublicCinemaComboPageResponse = z.infer<typeof publicCinemaComboPageResponseSchema>;

/** Whitelists the public cinema combo catalog fields. */
export function toPublicCinemaComboDto(combo: PublicCinemaCombo): PublicCinemaComboDto {
  return {
    id: combo.id,
    code: combo.code,
    name: combo.name,
    description: combo.description,
    imageUrl: combo.imageUrl,
    effectivePrice: combo.effectivePrice,
  };
}
