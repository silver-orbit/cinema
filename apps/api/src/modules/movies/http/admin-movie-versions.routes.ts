import { defineRoutes, route } from '@/common/http';
import { lowercaseIdParamsSchema as params } from '@/common/requests';
import type { AdminMovieVersionsController } from './admin-movie-versions.controller';
import { movieVersionResponseSchema, updateMovieVersionBodySchema } from './movie-versions.dto';

export function adminMovieVersionsRoutes(controller: AdminMovieVersionsController) {
  return defineRoutes('/admin/movie-versions', 'Movie versions', [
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
      handler: ({ params, body, auth, req }) => controller.update(params.id, body, auth, req),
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
      handler: ({ params, auth, req }) => controller.delete(params.id, auth, req),
    }),
  ]);
}
