import { defineRoutes, route } from '@/common/http';
import { z } from '@/openapi/zod';
import type { CatalogMoviesController } from './catalog-movies.controller';
import {
  catalogMovieSuggestionsQuery,
  listCatalogMoviesQuery,
  movieCardPageResponse,
  movieDetailResponse,
  movieSuggestionsResponse,
} from './catalog-movies.dto';

// Any text reaches the lookup, so a malformed slug is the same 404 as a hidden one.
const params = z.object({ slug: z.string().max(200) });

const VISIBILITY = 'Only published movies, chain-wide; drafts and archived movies never appear. ';

export function catalogMoviesRoutes(controller: CatalogMoviesController) {
  return defineRoutes('/catalog/movies', 'Movies', [
    route({
      method: 'get',
      path: '/',
      operationId: 'listCatalogMovies',
      summary: 'List public movies',
      description:
        VISIBILITY +
        'status splits them by release date in Vietnam: now_showing on and after it, coming_soon before it, with or without screenings. ' +
        'Filters apply before counting. Sort by releaseDate or title.',
      access: 'public',
      request: { query: listCatalogMoviesQuery },
      response: movieCardPageResponse,
      handler: ({ query }) => controller.list(query),
    }),
    // Declared before /:slug so "suggestions" is never read as a slug.
    route({
      method: 'get',
      path: '/suggestions',
      operationId: 'suggestCatalogMovies',
      summary: 'Suggest public movies for a search box',
      description:
        VISIBILITY + 'Titles that start with q come first. A blank q returns an empty list.',
      access: 'public',
      request: { query: catalogMovieSuggestionsQuery },
      response: movieSuggestionsResponse,
      handler: ({ query }) => controller.suggestions(query),
    }),
    route({
      method: 'get',
      path: '/:slug',
      operationId: 'getCatalogMovie',
      summary: 'Get a public movie by slug',
      description:
        VISIBILITY +
        'A coming-soon movie has a page before any screening. Returns 404 MOVIE.NOT_FOUND for a hidden or unknown slug.',
      access: 'public',
      request: { params },
      response: movieDetailResponse,
      errors: [404],
      handler: ({ params }) => controller.get(params.slug),
    }),
  ]);
}
