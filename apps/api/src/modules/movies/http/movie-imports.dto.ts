import { paginatedResponseSchema, successResponseSchema } from '@/common/responses';
import { z } from '@/openapi/zod';
import { MOVIE_GENRES } from '@repo/contracts';
import { TMDB_LANGUAGES, TMDB_MAX_PAGE } from '../model/tmdb.client';
import type { TmdbMovieDraft, TmdbMovieSummary } from '../services/movie-imports.service';

const language = z
  .enum(TMDB_LANGUAGES)
  .default('vi-VN')
  .describe('Language of titles and the synopsis. TMDB falls back to the original when missing.');

export const searchTmdbMoviesQuerySchema = z.object({
  q: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .refine((value) => !value.includes('\0'), 'Must not contain a NUL character')
    .describe('Search text, sent to TMDB as a query parameter.'),
  page: z.coerce.number().int().min(1).max(TMDB_MAX_PAGE).default(1),
  language,
});
export type SearchTmdbMoviesQuery = z.infer<typeof searchTmdbMoviesQuerySchema>;

export const tmdbMovieQuerySchema = z.object({ language });
export type TmdbMovieQuery = z.infer<typeof tmdbMovieQuerySchema>;

export const tmdbMovieParamsSchema = z.object({
  tmdbId: z.coerce.number().int().min(1).max(2_147_483_647),
});

const summaryFields = {
  tmdbId: z.int(),
  title: z.string(),
  originalTitle: z.string().nullable(),
  releaseDate: z.iso.date().nullable(),
  posterUrl: z.string().nullable(),
};

const tmdbMovieSummaryDto = z.object(summaryFields).openapi('TmdbMovieSummary');

const tmdbMovieDraftDto = z
  .object({
    ...summaryFields,
    synopsis: z.string().nullable(),
    durationMinutes: z.int().nullable(),
    backdropUrl: z.string().nullable(),
    trailerUrl: z.string().nullable(),
    genres: z.array(z.enum(MOVIE_GENRES)),
    unmatchedGenres: z
      .array(z.string())
      .describe('TMDB genres with no MOVIE_GENRES match, shown for the admin to check.'),
    directorNames: z.array(z.string()),
    castNames: z.array(z.string()).describe('At most 20, in billing order.'),
  })
  .openapi('TmdbMovieDraft');

export const tmdbMoviePageResponseSchema = paginatedResponseSchema(
  tmdbMovieSummaryDto,
  'TmdbMovieSummaryPage',
);
export const tmdbMovieDraftResponseSchema = successResponseSchema(
  tmdbMovieDraftDto,
  'TmdbMovieDraftResponse',
);
export type TmdbMoviePageResponse = z.infer<typeof tmdbMoviePageResponseSchema>;
export type TmdbMovieDraftResponse = z.infer<typeof tmdbMovieDraftResponseSchema>;

/** Whitelists the response fields. */
export function toTmdbMovieSummaryDto(movie: TmdbMovieSummary): TmdbMovieSummary {
  return {
    tmdbId: movie.tmdbId,
    title: movie.title,
    originalTitle: movie.originalTitle,
    releaseDate: movie.releaseDate,
    posterUrl: movie.posterUrl,
  };
}

export function toTmdbMovieDraftDto(movie: TmdbMovieDraft): TmdbMovieDraft {
  return {
    ...toTmdbMovieSummaryDto(movie),
    synopsis: movie.synopsis,
    durationMinutes: movie.durationMinutes,
    backdropUrl: movie.backdropUrl,
    trailerUrl: movie.trailerUrl,
    genres: movie.genres,
    unmatchedGenres: movie.unmatchedGenres,
    directorNames: movie.directorNames,
    castNames: movie.castNames,
  };
}
