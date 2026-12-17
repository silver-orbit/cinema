import { MOVIE_GENRES } from '@repo/contracts';
import { pageQuerySchema, sortQuerySchema } from '@/common/requests';
import { paginatedResponseSchema, successResponseSchema } from '@/common/responses';
import { z } from '@/openapi/zod';
import { MOVIE_SORT_FIELDS, MOVIE_STATUSES, type Movie } from '../model/movies.model';

const noNul = (value: string) => !value.includes('\0');

/** Trimmed, non-empty and free of NUL, which PostgreSQL text rejects. */
const text = (max: number) =>
  z.string().trim().min(1).max(max).refine(noNul, 'Must not contain a NUL character');

const httpUrl = z
  .url({ protocol: /^https?$/ })
  .max(2048)
  .openapi({ type: 'string', format: 'uri', maxLength: 2048 });

/** PostgreSQL has no year 0000, which z.iso.date() would accept. */
const releaseDate = z.iso
  .date()
  .refine((value) => !value.startsWith('0000'), 'Year must be 0001 or later');

const uniqueItems = <T>(items: T[]) => new Set(items).size === items.length;

const names = z
  .array(text(100))
  .max(50)
  .refine(uniqueItems, 'Must not repeat a name')
  .describe('Display order is kept.');

export const movieSlugSchema = z
  .string()
  .trim()
  .max(200)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Use lower-case letters, digits and single hyphens')
  .refine((slug) => slug !== 'suggestions', 'This slug is reserved for movie suggestions')
  .describe('Lower-case movie slug. The value "suggestions" is reserved.');

const movieFields = {
  tmdbId: z.int().min(1).max(2_147_483_647).nullable(),
  title: text(200),
  slug: movieSlugSchema,
  originalTitle: text(200).nullable(),
  synopsis: text(5000).nullable(),
  durationMinutes: z.int().min(1).max(600).nullable(),
  releaseDate: releaseDate.nullable(),
  ageRating: text(20).nullable().describe('For example P, K, T13, T16, T18 or C.'),
  posterUrl: httpUrl.nullable(),
  backdropUrl: httpUrl.nullable(),
  trailerUrl: httpUrl.nullable(),
  genres: z
    .array(z.enum(MOVIE_GENRES))
    .max(MOVIE_GENRES.length)
    .refine(uniqueItems, 'Must not repeat a genre')
    .describe('Names from MOVIE_GENRES. Order is kept; [] clears them.'),
  directorNames: names,
  castNames: names,
  isFeatured: z.boolean(),
};

const movieFieldsSchema = z.object(movieFields);

/** Unknown keys, status and ids are dropped. A draft may leave everything but title and slug out. */
export const createMovieBodySchema = movieFieldsSchema
  .partial()
  .required({ title: true, slug: true })
  .openapi('CreateMovieRequest');
export type CreateMovieBody = z.infer<typeof createMovieBodySchema>;

/** A missing field is kept; null clears a nullable one. */
export const updateMovieBodySchema = movieFieldsSchema
  .partial()
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    message: 'Send at least one field',
  })
  .openapi('UpdateMovieRequest');
export type UpdateMovieBody = z.infer<typeof updateMovieBodySchema>;

export const listMoviesQuerySchema = pageQuerySchema.extend({
  q: text(100).optional().describe('Matches title, original title or slug.'),
  status: z.enum(MOVIE_STATUSES).optional(),
  genre: z.enum(MOVIE_GENRES).optional().describe('One genre name. Omit to list every genre.'),
  sort: sortQuerySchema(MOVIE_SORT_FIELDS, ['createdAt:desc']),
});
export type ListMoviesQuery = z.infer<typeof listMoviesQuerySchema>;

const movieAdminDtoSchema = z
  .object({
    id: z.uuid(),
    tmdbId: z.int().nullable(),
    title: z.string(),
    slug: z.string(),
    originalTitle: z.string().nullable(),
    synopsis: z.string().nullable(),
    durationMinutes: z.int().nullable(),
    releaseDate: z.iso.date().nullable(),
    ageRating: z.string().nullable(),
    posterUrl: z.string().nullable(),
    backdropUrl: z.string().nullable(),
    trailerUrl: z.string().nullable(),
    genres: z.array(z.enum(MOVIE_GENRES)),
    directorNames: z.array(z.string()),
    castNames: z.array(z.string()),
    isFeatured: z.boolean(),
    status: z.enum(MOVIE_STATUSES),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .openapi('MovieAdmin');
export type MovieAdminDto = z.infer<typeof movieAdminDtoSchema>;

export const movieAdminResponseSchema = successResponseSchema(
  movieAdminDtoSchema,
  'MovieAdminResponse',
);
export const movieAdminPageResponseSchema = paginatedResponseSchema(
  movieAdminDtoSchema,
  'MovieAdminPage',
);
export type MovieAdminResponse = z.infer<typeof movieAdminResponseSchema>;
export type MovieAdminPageResponse = z.infer<typeof movieAdminPageResponseSchema>;

/** Whitelists the response fields. */
export function toMovieAdminDto(movie: Movie): MovieAdminDto {
  return {
    id: movie.id,
    tmdbId: movie.tmdbId,
    title: movie.title,
    slug: movie.slug,
    originalTitle: movie.originalTitle,
    synopsis: movie.synopsis,
    durationMinutes: movie.durationMinutes,
    releaseDate: movie.releaseDate,
    ageRating: movie.ageRating,
    posterUrl: movie.posterUrl,
    backdropUrl: movie.backdropUrl,
    trailerUrl: movie.trailerUrl,
    genres: movie.genres,
    directorNames: movie.directorNames,
    castNames: movie.castNames,
    isFeatured: movie.isFeatured,
    status: movie.status,
    createdAt: movie.createdAt.toISOString(),
    updatedAt: movie.updatedAt.toISOString(),
  };
}
