import { DIMENSIONS, EXPERIENCES } from '@repo/contracts';
import { pageQuerySchema } from '@/common/requests';
import { paginatedResponseSchema, successResponseSchema } from '@/common/responses';
import { z } from '@/openapi/zod';
import { MOVIE_VERSION_STATUSES, type MovieVersion } from '../model/movie-versions.model';

/** ISO 639-1, two lower-case letters such as vi, en or ko. */
const languageCode = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z]{2}$/, 'Use a two-letter ISO 639-1 code such as vi or en')
  .openapi({ type: 'string', pattern: '^[a-z]{2}$', example: 'vi' });

/** `.openapi()` on `languageCode` would swallow `.nullable()`, so give it its own override. */
const nullableLanguageCode = languageCode.nullable().openapi({
  type: ['string', 'null'],
  pattern: '^[a-z]{2}$',
  example: 'vi',
  description: 'null for no subtitles.',
});

const versionFields = {
  dimension: z.enum(DIMENSIONS),
  experience: z.enum(EXPERIENCES),
  audioLanguageCode: languageCode,
  subtitleLanguageCode: nullableLanguageCode,
  status: z.enum(MOVIE_VERSION_STATUSES),
};
const versionFieldsSchema = z.object(versionFields);

/** The movie comes from the path; unknown keys are dropped. */
export const createMovieVersionBodySchema = versionFieldsSchema
  .partial({ subtitleLanguageCode: true, status: true })
  .openapi('CreateMovieVersionRequest');
export type CreateMovieVersionBody = z.infer<typeof createMovieVersionBodySchema>;

/** A missing field is kept; subtitleLanguageCode: null removes the subtitles. */
export const updateMovieVersionBodySchema = versionFieldsSchema
  .partial()
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    message: 'Send at least one field',
  })
  .openapi('UpdateMovieVersionRequest');
export type UpdateMovieVersionBody = z.infer<typeof updateMovieVersionBodySchema>;

export const listMovieVersionsQuerySchema = pageQuerySchema.extend({
  status: z.enum(MOVIE_VERSION_STATUSES).optional(),
  dimension: z.enum(DIMENSIONS).optional(),
  experience: z.enum(EXPERIENCES).optional(),
});
export type ListMovieVersionsQuery = z.infer<typeof listMovieVersionsQuerySchema>;

const movieVersionDtoSchema = z
  .object({
    id: z.uuid(),
    movieId: z.uuid(),
    dimension: z.enum(DIMENSIONS),
    experience: z.enum(EXPERIENCES),
    audioLanguageCode: z.string(),
    subtitleLanguageCode: z.string().nullable(),
    status: z.enum(MOVIE_VERSION_STATUSES),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .openapi('MovieVersion');
export type MovieVersionDto = z.infer<typeof movieVersionDtoSchema>;

export const movieVersionResponseSchema = successResponseSchema(
  movieVersionDtoSchema,
  'MovieVersionResponse',
);
export const movieVersionPageResponseSchema = paginatedResponseSchema(
  movieVersionDtoSchema,
  'MovieVersionPage',
);
export type MovieVersionResponse = z.infer<typeof movieVersionResponseSchema>;
export type MovieVersionPageResponse = z.infer<typeof movieVersionPageResponseSchema>;

/** Whitelists the response fields. */
export function toMovieVersionDto(version: MovieVersion): MovieVersionDto {
  return {
    id: version.id,
    movieId: version.movieId,
    dimension: version.dimension,
    experience: version.experience,
    audioLanguageCode: version.audioLanguageCode,
    subtitleLanguageCode: version.subtitleLanguageCode,
    status: version.status,
    createdAt: version.createdAt.toISOString(),
    updatedAt: version.updatedAt.toISOString(),
  };
}
