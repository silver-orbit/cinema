import { CONCESSION_TYPES } from '@repo/contracts';
import { pageQuerySchema, sortQuerySchema } from '@/common/requests';
import { paginatedResponseSchema, successResponseSchema } from '@/common/responses';
import { z } from '@/openapi/zod';
import {
  CONCESSION_MAX_PRICE,
  CONCESSION_SORT_FIELDS,
  CONCESSION_STATUSES,
  type Concession,
} from '../model/concessions.model';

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
  .describe('Unique concession code normalized to upper case.');

const httpUrl = z
  .url({ protocol: /^https?$/ })
  .max(2048)
  .openapi({ type: 'string', format: 'uri', maxLength: 2048 });

const priceSchema = z
  .int()
  .min(0)
  .max(CONCESSION_MAX_PRICE)
  .describe('Default catalog price in VND (integer >= 0).');

const concessionFields = {
  code: codeSchema,
  type: z.enum(CONCESSION_TYPES),
  name: text(200),
  description: text(2000).nullable(),
  imageUrl: httpUrl.nullable(),
  price: priceSchema,
  status: z.enum(CONCESSION_STATUSES),
};

const concessionFieldsSchema = z.object(concessionFields);

/** Unknown keys (such as cinemaId or priceOverride) and ids are stripped. Status defaults to active. */
export const createConcessionBodySchema = concessionFieldsSchema
  .partial({ type: true, description: true, imageUrl: true, status: true })
  .openapi('CreateConcessionRequest');
export type CreateConcessionBody = z.infer<typeof createConcessionBodySchema>;

/** Missing fields are kept; null clears description or imageUrl; unknown keys are stripped. */
export const updateConcessionBodySchema = concessionFieldsSchema
  .partial()
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    message: 'Send at least one field',
  })
  .openapi('UpdateConcessionRequest');
export type UpdateConcessionBody = z.infer<typeof updateConcessionBodySchema>;

export const listConcessionsQuerySchema = pageQuerySchema.extend({
  type: z.enum(CONCESSION_TYPES).optional(),
  q: text(100).optional().describe('Matches concession code or name.'),
  status: z.enum(CONCESSION_STATUSES).optional(),
  sort: sortQuerySchema(CONCESSION_SORT_FIELDS, ['createdAt:desc']),
});
export type ListConcessionsQuery = z.infer<typeof listConcessionsQuerySchema>;

const concessionDtoSchema = z
  .object({
    id: z.uuid(),
    type: z.enum(CONCESSION_TYPES),
    code: z.string(),
    name: z.string(),
    description: z.string().nullable(),
    imageUrl: z.string().nullable(),
    price: z.int(),
    status: z.enum(CONCESSION_STATUSES),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .openapi('Concession');
export type ConcessionDto = z.infer<typeof concessionDtoSchema>;

export const concessionResponseSchema = successResponseSchema(
  concessionDtoSchema,
  'ConcessionResponse',
);
export const concessionPageResponseSchema = paginatedResponseSchema(
  concessionDtoSchema,
  'ConcessionPage',
);
export type ConcessionResponse = z.infer<typeof concessionResponseSchema>;
export type ConcessionPageResponse = z.infer<typeof concessionPageResponseSchema>;

/** Whitelists the response fields. */
export function toConcessionDto(concession: Concession): ConcessionDto {
  return {
    id: concession.id,
    type: concession.type,
    code: concession.code,
    name: concession.name,
    description: concession.description,
    imageUrl: concession.imageUrl,
    price: concession.price,
    status: concession.status,
    createdAt: concession.createdAt.toISOString(),
    updatedAt: concession.updatedAt.toISOString(),
  };
}
