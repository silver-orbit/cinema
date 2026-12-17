import { EXPERIENCES } from '@repo/contracts';
import { pageQuerySchema, sortQuerySchema } from '@/common/requests';
import { paginatedResponseSchema, successResponseSchema } from '@/common/responses';
import { z } from '@/openapi/zod';
import {
  CATALOG_CINEMA_SORT_FIELDS,
  type CatalogCinema,
  type CatalogCinemaDetail,
  type CatalogCinemaRoom,
} from '../model/catalog-cinemas.model';

const noNul = (value: string) => !value.includes('\0');
const search = z.string().trim().max(100).refine(noNul, 'Must not contain a NUL character');

export const listCatalogCinemasQuerySchema = pageQuerySchema.extend({
  q: search
    .optional()
    .describe(
      'Matches cinema name, slug, street address, ward or province. Blank lists every active cinema.',
    ),
  province: search.optional().describe('Exact province match. Blank lists every province.'),
  sort: sortQuerySchema(CATALOG_CINEMA_SORT_FIELDS, ['name:asc']).describe(
    'Sort by name or province. Defaults to name:asc.',
  ),
});
export type ListCatalogCinemasQuery = z.infer<typeof listCatalogCinemasQuerySchema>;

const cinemaPublicFields = {
  id: z.uuid(),
  name: z.string(),
  slug: z.string(),
  streetAddress: z.string(),
  ward: z.string(),
  province: z.string(),
  phone: z.string().nullable(),
};

const cinemaPublicSchema = z.object(cinemaPublicFields).openapi('CinemaPublic');
export type CinemaPublicDto = z.infer<typeof cinemaPublicSchema>;

const cinemaPublicRoomSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    experiences: z.array(z.enum(EXPERIENCES)),
    supports3D: z.boolean(),
  })
  .openapi('CinemaPublicRoom');
export type CinemaPublicRoomDto = z.infer<typeof cinemaPublicRoomSchema>;

const cinemaPublicDetailSchema = z
  .object({
    ...cinemaPublicFields,
    rooms: z
      .array(cinemaPublicRoomSchema)
      .describe('Active auditoriums ordered by name, without seat layouts or internal codes.'),
  })
  .openapi('CinemaPublicDetail');
export type CinemaPublicDetailDto = z.infer<typeof cinemaPublicDetailSchema>;

export const cinemaPublicPageResponseSchema = paginatedResponseSchema(
  cinemaPublicSchema,
  'CinemaPublicPage',
);
export const cinemaPublicDetailResponseSchema = successResponseSchema(
  cinemaPublicDetailSchema,
  'CinemaPublicDetailResponse',
);
export type CinemaPublicPageResponse = z.infer<typeof cinemaPublicPageResponseSchema>;
export type CinemaPublicDetailResponse = z.infer<typeof cinemaPublicDetailResponseSchema>;

/** Whitelists public cinema fields; operational status and timestamps are never exposed. */
export function toCinemaPublicDto(cinema: CatalogCinema): CinemaPublicDto {
  return {
    id: cinema.id,
    name: cinema.name,
    slug: cinema.slug,
    streetAddress: cinema.streetAddress,
    ward: cinema.ward,
    province: cinema.province,
    phone: cinema.phone,
  };
}

export function toCinemaPublicRoomDto(room: CatalogCinemaRoom): CinemaPublicRoomDto {
  return {
    id: room.id,
    name: room.name,
    experiences: [...room.experiences],
    supports3D: room.supports3D,
  };
}

export function toCinemaPublicDetailDto(cinema: CatalogCinemaDetail): CinemaPublicDetailDto {
  return {
    ...toCinemaPublicDto(cinema),
    rooms: cinema.rooms.map(toCinemaPublicRoomDto),
  };
}
