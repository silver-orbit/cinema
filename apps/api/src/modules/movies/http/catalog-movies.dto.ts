import { pageQuerySchema, sortQuerySchema } from '@/common/requests';
import { paginatedResponseSchema, successResponseSchema } from '@/common/responses';
import { z } from '@/openapi/zod';
import { DIMENSIONS, EXPERIENCES, MOVIE_GENRES } from '@repo/contracts';
import {
  CATALOG_MOVIE_SORT_FIELDS,
  CATALOG_MOVIE_STATUSES,
  type CatalogMovieCard,
  type CatalogMovieDetail,
  type CatalogMovieFormat,
  type CatalogMovieSuggestion,
} from '../model/catalog-movies.model';
import { catalogStatus } from '../services/catalog-movies.policy';

const noNul = (value: string) => !value.includes('\0');
const search = z.string().trim().max(100).refine(noNul, 'Must not contain a NUL character');

export const listCatalogMoviesQuerySchema = pageQuerySchema.extend({
  q: search.optional().describe('Matches title or original title. Blank lists every movie.'),
  genre: z.enum(MOVIE_GENRES).optional().describe('One genre name. Omit to list every genre.'),
  status: z
    .enum(CATALOG_MOVIE_STATUSES)
    .optional()
    .describe(
      'now_showing from the release date in Vietnam, coming_soon before it. Omit for both.',
    ),
  // Not z.coerce.boolean(): it reads the string 'false' as true.
  isFeatured: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional()
    .openapi({ type: 'boolean' })
    .describe('true lists the carousel movies.'),
  sort: sortQuerySchema(CATALOG_MOVIE_SORT_FIELDS, []).describe(
    'Defaults to releaseDate:asc for coming_soon and releaseDate:desc otherwise.',
  ),
});
export type ListCatalogMoviesQuery = z.infer<typeof listCatalogMoviesQuerySchema>;

export const catalogMovieSuggestionsQuerySchema = z.object({
  q: search.describe('Matches title or original title. Blank returns an empty list.'),
  limit: z.coerce.number().int().min(1).max(10).default(5),
});
export type CatalogMovieSuggestionsQuery = z.infer<typeof catalogMovieSuggestionsQuerySchema>;

const cardFields = {
  id: z.uuid(),
  slug: z.string(),
  title: z.string(),
  synopsis: z.string().nullable(),
  posterUrl: z.string().nullable(),
  backdropUrl: z.string().nullable(),
  ageRating: z.string().nullable(),
  durationMinutes: z.int().nullable(),
  releaseDate: z.iso.date(),
  genres: z.array(z.enum(MOVIE_GENRES)),
  isFeatured: z.boolean(),
  status: z.enum(CATALOG_MOVIE_STATUSES),
};

const movieCardSchema = z.object(cardFields).openapi('MovieCard');
type MovieCardDto = z.infer<typeof movieCardSchema>;

const movieFormatSchema = z
  .object({
    id: z.uuid(),
    dimension: z.enum(DIMENSIONS),
    experience: z.enum(EXPERIENCES),
    audioLanguageCode: z.string(),
    subtitleLanguageCode: z.string().nullable(),
  })
  .openapi('MovieFormat');

const movieDetailSchema = z
  .object({
    ...cardFields,
    originalTitle: z.string().nullable(),
    trailerUrl: z.string().nullable(),
    directorNames: z.array(z.string()),
    castNames: z.array(z.string()),
    formats: z.array(movieFormatSchema).describe('Active versions in the order they were added.'),
  })
  .openapi('MovieDetail');
type MovieDetailDto = z.infer<typeof movieDetailSchema>;

const movieSuggestionSchema = z
  .object({
    id: z.uuid(),
    slug: z.string(),
    title: z.string(),
    posterUrl: z.string().nullable(),
  })
  .openapi('MovieSuggestion');

export const movieCardPageResponseSchema = paginatedResponseSchema(
  movieCardSchema,
  'MovieCardPage',
);
export const movieDetailResponseSchema = successResponseSchema(
  movieDetailSchema,
  'MovieDetailResponse',
);
export const movieSuggestionsResponseSchema = successResponseSchema(
  z.array(movieSuggestionSchema),
  'MovieSuggestionsResponse',
);
export type MovieCardPageResponse = z.infer<typeof movieCardPageResponseSchema>;
export type MovieDetailResponse = z.infer<typeof movieDetailResponseSchema>;
export type MovieSuggestionsResponse = z.infer<typeof movieSuggestionsResponseSchema>;

/** Whitelists the card fields; `today` is the Vietnam date the status is read against. */
export function toMovieCardDto(movie: CatalogMovieCard, today: string): MovieCardDto {
  return {
    id: movie.id,
    slug: movie.slug,
    title: movie.title,
    synopsis: movie.synopsis,
    posterUrl: movie.posterUrl,
    backdropUrl: movie.backdropUrl,
    ageRating: movie.ageRating,
    durationMinutes: movie.durationMinutes,
    releaseDate: movie.releaseDate,
    genres: movie.genres,
    isFeatured: movie.isFeatured,
    status: catalogStatus(movie.releaseDate, today),
  };
}

export function toMovieDetailDto(
  movie: CatalogMovieDetail,
  formats: CatalogMovieFormat[],
  today: string,
): MovieDetailDto {
  return {
    ...toMovieCardDto(movie, today),
    originalTitle: movie.originalTitle,
    trailerUrl: movie.trailerUrl,
    directorNames: movie.directorNames,
    castNames: movie.castNames,
    formats: formats.map((f) => ({
      id: f.id,
      dimension: f.dimension,
      experience: f.experience,
      audioLanguageCode: f.audioLanguageCode,
      subtitleLanguageCode: f.subtitleLanguageCode,
    })),
  };
}

export function toMovieSuggestionDto(movie: CatalogMovieSuggestion) {
  return { id: movie.id, slug: movie.slug, title: movie.title, posterUrl: movie.posterUrl };
}
