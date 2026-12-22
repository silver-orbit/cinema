import { defineRoutes, route } from '@/common/http';
import { clientIpKey, createRateLimit, type RateLimitStore } from '@repo/backend';
import type { AdminMovieImportsController } from './admin-movie-imports.controller';
import {
  searchTmdbMoviesQuerySchema,
  tmdbMovieDraftResponseSchema,
  tmdbMoviePageResponseSchema,
  tmdbMovieParamsSchema,
  tmdbMovieQuerySchema,
} from './movie-imports.dto';

const UPSTREAM_ERRORS =
  'Returns 503 MOVIE_IMPORT.NOT_CONFIGURED without a TMDB token, 503 MOVIE_IMPORT.UNAVAILABLE when TMDB is rate-limiting or unreachable, ' +
  '502 MOVIE_IMPORT.BAD_GATEWAY when TMDB fails or answers in another shape, and 504 MOVIE_IMPORT.TIMEOUT when it is too slow. ' +
  'Nothing is saved: review the values, then create the movie with POST /admin/movies.';

export function adminMovieImportsRoutes(
  controller: AdminMovieImportsController,
  store?: RateLimitStore,
) {
  // Shared by both TMDB routes, per admin, so one person cannot use up the TMDB quota of the key.
  const importRateLimit = [
    createRateLimit({
      name: 'movie-imports-tmdb',
      limit: 60,
      windowMs: 60_000,
      key: (req) => req.auth?.userId ?? clientIpKey(req),
      store,
    }),
  ];

  return defineRoutes('/admin/movie-imports', 'Movies', [
    route({
      method: 'get',
      path: '/tmdb',
      operationId: 'searchTmdbMovies',
      summary: 'Search TMDB movies to prefill the movie form (admin)',
      description: `Pages of 20 in TMDB relevance order. Adult titles are excluded. ${UPSTREAM_ERRORS}`,
      access: 'movies:manage',
      rateLimit: importRateLimit,
      request: { query: searchTmdbMoviesQuerySchema },
      response: tmdbMoviePageResponseSchema,
      errors: [502, 503, 504],
      handler: ({ query }) => controller.search(query),
    }),
    route({
      method: 'get',
      path: '/tmdb/:tmdbId',
      operationId: 'getTmdbMovie',
      summary: 'Read one TMDB movie as movie form values (admin)',
      description:
        'Genres are mapped to MOVIE_GENRES (Science Fiction becomes Sci-Fi); the others come back in unmatchedGenres. ' +
        'ageRating is never filled because TMDB ratings are not Vietnamese ratings. ' +
        `Returns 404 MOVIE_IMPORT.NOT_FOUND for an unknown id. ${UPSTREAM_ERRORS}`,
      access: 'movies:manage',
      rateLimit: importRateLimit,
      request: { params: tmdbMovieParamsSchema, query: tmdbMovieQuerySchema },
      response: tmdbMovieDraftResponseSchema,
      errors: [404, 502, 503, 504],
      handler: ({ params, query }) => controller.get(params.tmdbId, query),
    }),
  ]);
}
