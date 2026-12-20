import { pageQuerySchema, sortQuerySchema } from '@/common/requests';
import { paginatedResponseSchema, successResponseSchema } from '@/common/responses';
import { z } from '@/openapi/zod';
import { CINEMA_SORT_FIELDS, CINEMA_STATUSES, type Cinema } from '../model/cinemas.model';

const noNul = (value: string) => !value.includes('\0');

/** Trimmed, non-empty and free of NUL, which PostgreSQL text rejects. */
const text = (max: number) =>
  z.string().trim().min(1).max(max).refine(noNul, 'Must not contain a NUL character');

export const cinemaSlugSchema = z
  .string()
  .trim()
  .max(200)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Use lower-case letters, digits and single hyphens');

const cinemaFields = {
  name: text(200),
  slug: cinemaSlugSchema,
  streetAddress: text(300),
  ward: text(100),
  province: text(100),
  phone: text(30).nullable(),
};

const cinemaFieldsSchema = z.object(cinemaFields);

/** Unknown keys, status and ids are dropped. New cinemas always start in draft. */
export const createCinemaBodySchema = cinemaFieldsSchema
  .partial({ phone: true })
  .openapi('CreateCinemaRequest');
export type CreateCinemaBody = z.infer<typeof createCinemaBodySchema>;

/** Missing fields are kept; null clears phone; status follows allowed transitions. */
export const updateCinemaBodySchema = cinemaFieldsSchema
  .partial()
  .extend({
    status: z.enum(CINEMA_STATUSES).optional(),
  })
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    message: 'Send at least one field',
  })
  .openapi('UpdateCinemaRequest');
export type UpdateCinemaBody = z.infer<typeof updateCinemaBodySchema>;

export const listCinemasQuerySchema = pageQuerySchema.extend({
  q: text(100).optional().describe('Matches name, slug, street address, ward or province.'),
  status: z.enum(CINEMA_STATUSES).optional(),
  province: text(100).optional().describe('Exact province match.'),
  sort: sortQuerySchema(CINEMA_SORT_FIELDS, ['createdAt:desc']),
});
export type ListCinemasQuery = z.infer<typeof listCinemasQuerySchema>;

const cinemaAdminDtoSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    slug: z.string(),
    streetAddress: z.string(),
    ward: z.string(),
    province: z.string(),
    phone: z.string().nullable(),
    status: z.enum(CINEMA_STATUSES),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .openapi('CinemaAdmin');
export type CinemaAdminDto = z.infer<typeof cinemaAdminDtoSchema>;

export const cinemaAdminResponseSchema = successResponseSchema(
  cinemaAdminDtoSchema,
  'CinemaAdminResponse',
);
export const cinemaAdminPageResponseSchema = paginatedResponseSchema(
  cinemaAdminDtoSchema,
  'CinemaAdminPage',
);
export type CinemaAdminResponse = z.infer<typeof cinemaAdminResponseSchema>;
export type CinemaAdminPageResponse = z.infer<typeof cinemaAdminPageResponseSchema>;

/** Whitelists the response fields. */
export function toCinemaAdminDto(cinema: Cinema): CinemaAdminDto {
  return {
    id: cinema.id,
    name: cinema.name,
    slug: cinema.slug,
    streetAddress: cinema.streetAddress,
    ward: cinema.ward,
    province: cinema.province,
    phone: cinema.phone,
    status: cinema.status,
    createdAt: cinema.createdAt.toISOString(),
    updatedAt: cinema.updatedAt.toISOString(),
  };
}
