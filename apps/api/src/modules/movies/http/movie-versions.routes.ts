import { defineRoutes, route } from '@/common/http';
import { z } from '@/openapi/zod';
import type { MovieVersionsController } from './movie-versions.controller';
import {
  createMovieVersionBodySchema,
  listMovieVersionsQuerySchema,
  movieVersionPageResponseSchema,
  movieVersionResponseSchema,
  updateMovieVersionBodySchema,
} from './movie-versions.dto';

// Lower case, because the showtime usage reader keys its Map by PostgreSQL's spelling.
const params = z.object({ id: z.uuid().toLowerCase() });

const TAG = 'Movie versions';

/** Listing and creating hang off the movie; one version is addressed on its own. */
export function movieVersionsRoutes(versions: MovieVersionsController) {
  return [
    defineRoutes('/movies', TAG, [
      route({
        method: 'get',
        path: '/:id/versions',
        operationId: 'listMovieVersions',
        summary: 'List the versions of a movie (staff)',
        description:
          'Oldest first. Filter by status, dimension or experience, for example status=active for a screening form. Returns 404 MOVIE.NOT_FOUND.',
        access: 'movie-versions:read',
        request: { params, query: listMovieVersionsQuerySchema },
        response: movieVersionPageResponseSchema,
        errors: [404],
        handler: ({ params, query }) => versions.list(params.id, query),
      }),
      route({
        method: 'post',
        path: '/:id/versions',
        operationId: 'createMovieVersion',
        summary: 'Add a version to a movie (admin)',
        description:
          'Works for a draft movie too. Status defaults to active and subtitleLanguageCode to null. ' +
          'Returns 404 MOVIE.NOT_FOUND or 409 MOVIE_VERSION.DUPLICATE when the movie already has the same dimension, experience, audio and subtitle, two missing subtitles included.',
        access: 'movie-versions:manage',
        request: { params, body: createMovieVersionBodySchema },
        response: movieVersionResponseSchema,
        status: 201,
        errors: [404, 409],
        handler: ({ params, body, auth, req }) => versions.create(params.id, body, auth, req),
      }),
    ]),
    defineRoutes('/movie-versions', TAG, [
      route({
        method: 'patch',
        path: '/:id',
        operationId: 'updateMovieVersion',
        summary: 'Update a movie version (admin)',
        description:
          'Missing fields are kept; subtitleLanguageCode: null removes the subtitles. ' +
          'Returns 404 MOVIE_VERSION.NOT_FOUND, 409 MOVIE_VERSION.DUPLICATE, ' +
          '409 MOVIE_VERSION.IN_USE when the format or a language changes after any screening referenced the version, cancelled ones included, ' +
          'and 409 MOVIE_VERSION.SCHEDULED when deactivating it while screenings are running or upcoming. ' +
          'Returns 409 MOVIE_VERSION.LAST_ACTIVE if a published movie would lose its last active version.',
        access: 'movie-versions:manage',
        request: { params, body: updateMovieVersionBodySchema },
        response: movieVersionResponseSchema,
        errors: [404, 409],
        handler: ({ params, body, auth, req }) => versions.update(params.id, body, auth, req),
      }),
      route({
        method: 'delete',
        path: '/:id',
        operationId: 'deleteMovieVersion',
        summary: 'Delete an unused movie version (admin)',
        description:
          'Returns 404 MOVIE_VERSION.NOT_FOUND or 409 MOVIE_VERSION.IN_USE when any screening references it, cancelled ones included. Deactivate it instead. ' +
          'Returns 409 MOVIE_VERSION.LAST_ACTIVE if a published movie would lose its last active version.',
        access: 'movie-versions:manage',
        request: { params },
        status: 204,
        errors: [404, 409],
        handler: ({ params, auth, req }) => versions.delete(params.id, auth, req),
      }),
    ]),
  ];
}
