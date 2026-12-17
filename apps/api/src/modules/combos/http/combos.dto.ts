import { pageQuerySchema, sortQuerySchema } from '@/common/requests';
import { paginatedResponseSchema, successResponseSchema } from '@/common/responses';
import { z } from '@/openapi/zod';
import {
  COMBO_MAX_PRICE,
  COMBO_SORT_FIELDS,
  COMBO_STATUSES,
  type Combo,
} from '../model/combos.model';

const noNul = (value: string) => !value.includes('\0');

/** Trimmed, non-empty and free of NUL, which PostgreSQL text rejects. */
const text = (max: number) =>
  z.string().trim().min(1).max(max).refine(noNul, 'Must not contain a NUL character');

const codeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .min(1)
  .max(50)
  .refine(noNul, 'Must not contain a NUL character')
  .describe('Unique combo code normalized to upper case.');

const httpUrl = z
  .url({ protocol: /^https?$/ })
  .max(2048)
  .openapi({ type: 'string', format: 'uri', maxLength: 2048 });

const priceSchema = z
  .int()
  .min(0)
  .max(COMBO_MAX_PRICE)
  .describe('Default catalog price in VND (integer >= 0).');

const comboFields = {
  code: codeSchema,
  name: text(200),
  description: text(2000).nullable(),
  imageUrl: httpUrl.nullable(),
  price: priceSchema,
  status: z.enum(COMBO_STATUSES),
};

const comboFieldsSchema = z.object(comboFields);

/** Unknown keys (such as cinemaId or priceOverride) and ids are stripped. Status defaults to active. */
export const createComboBodySchema = comboFieldsSchema
  .partial({ description: true, imageUrl: true, status: true })
  .openapi('CreateComboRequest');
export type CreateComboBody = z.infer<typeof createComboBodySchema>;

/** Missing fields are kept; null clears description or imageUrl; unknown keys are stripped. */
export const updateComboBodySchema = comboFieldsSchema
  .partial()
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    message: 'Send at least one field',
  })
  .openapi('UpdateComboRequest');
export type UpdateComboBody = z.infer<typeof updateComboBodySchema>;

export const listCombosQuerySchema = pageQuerySchema.extend({
  q: text(100).optional().describe('Matches combo code or name.'),
  status: z.enum(COMBO_STATUSES).optional(),
  sort: sortQuerySchema(COMBO_SORT_FIELDS, ['createdAt:desc']),
});
export type ListCombosQuery = z.infer<typeof listCombosQuerySchema>;

const comboDtoSchema = z
  .object({
    id: z.uuid(),
    code: z.string(),
    name: z.string(),
    description: z.string().nullable(),
    imageUrl: z.string().nullable(),
    price: z.int(),
    status: z.enum(COMBO_STATUSES),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .openapi('Combo');
export type ComboDto = z.infer<typeof comboDtoSchema>;

export const comboResponseSchema = successResponseSchema(comboDtoSchema, 'ComboResponse');
export const comboPageResponseSchema = paginatedResponseSchema(comboDtoSchema, 'ComboPage');
export type ComboResponse = z.infer<typeof comboResponseSchema>;
export type ComboPageResponse = z.infer<typeof comboPageResponseSchema>;

/** Whitelists the response fields. */
export function toComboDto(combo: Combo): ComboDto {
  return {
    id: combo.id,
    code: combo.code,
    name: combo.name,
    description: combo.description,
    imageUrl: combo.imageUrl,
    price: combo.price,
    status: combo.status,
    createdAt: combo.createdAt.toISOString(),
    updatedAt: combo.updatedAt.toISOString(),
  };
}
