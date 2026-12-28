import { defineRoutes, route } from '@/common/http';
import { lowercaseIdParamsSchema as params } from '@/common/requests';
import type { AdminMoviesController } from './admin-movies.controller';
import {
  createMovieVersionBodySchema,
  listMovieVersionsQuerySchema,
  movieVersionPageResponseSchema,
  movieVersionResponseSchema,
} from './movie-versions.dto';
import {
  createMovieBodySchema,
  listMoviesQuerySchema,
  movieAdminPageResponseSchema,
  movieAdminResponseSchema,
  updateMovieBodySchema,
} from './movies.dto';

export function adminMoviesRoutes(controller: AdminMoviesController) {
  return [
    defineRoutes('/admin/movies', 'Movies', [
      route({
        method: 'get',
        path: '/',
        operationId: 'listMovies',
        summary: 'List movies in every status (staff)',
        description:
          'Filters by q (title, original title or slug), status and one genre. Sort by createdAt, title or releaseDate; undated movies come last.',
        access: 'movies:read',
        request: { query: listMoviesQuerySchema },
        response: movieAdminPageResponseSchema,
        handler: ({ query }) => controller.list(query),
      }),
      route({
        method: 'post',
        path: '/',
        operationId: 'createMovie',
        summary: 'Create a draft movie (admin)',
        description:
          'Only title and slug are required; the rest can wait until publishing. Returns 409 MOVIE.SLUG_TAKEN or MOVIE.TMDB_TAKEN.',
        access: 'movies:manage',
        request: { body: createMovieBodySchema },
        response: movieAdminResponseSchema,
        status: 201,
        errors: [409],
        handler: ({ body, auth, req }) => controller.create(body, auth, req),
      }),
      route({
        method: 'get',
        path: '/:id',
        operationId: 'getMovie',
        summary: 'Read a movie in any status (staff)',
        access: 'movies:read',
        request: { params },
        response: movieAdminResponseSchema,
        errors: [404],
        handler: ({ params }) => controller.get(params.id),
      }),
      route({
        method: 'patch',
        path: '/:id',
        operationId: 'updateMovie',
        summary: 'Update movie details (admin)',
        description:
          'Missing fields are kept and null clears a nullable one. Status changes go through publish and archive. ' +
          'Returns 404 MOVIE.NOT_FOUND, 409 MOVIE.SLUG_TAKEN, MOVIE.TMDB_TAKEN or MOVIE.SCHEDULED when the duration changes while screenings are running or upcoming, ' +
          'and 422 MOVIE.INCOMPLETE when a published movie would lose a field it needs.',
        access: 'movies:manage',
        request: { params, body: updateMovieBodySchema },
        response: movieAdminResponseSchema,
        errors: [404, 409, 422],
        handler: ({ params, body, auth, req }) => controller.update(params.id, body, auth, req),
      }),
      route({
        method: 'post',
        path: '/:id/publish',
        operationId: 'publishMovie',
        summary: 'Publish a draft or archived movie (admin)',
        description:
          'No body. Needs durationMinutes, releaseDate, ageRating, posterUrl and at least one active version. ' +
          'Returns 422 MOVIE.INCOMPLETE listing every missing field in errors, with "versions" when no active version exists, or 404 MOVIE.NOT_FOUND. ' +
          'Publishing a published movie returns it unchanged.',
        access: 'movies:manage',
        request: { params },
        response: movieAdminResponseSchema,
        errors: [404, 422],
        handler: ({ params, auth, req }) => controller.publish(params.id, auth, req),
      }),
      route({
        method: 'post',
        path: '/:id/archive',
        operationId: 'archiveMovie',
        summary: 'Archive a published movie (admin)',
        description:
          'No body. Takes the movie off the public catalog without cancelling screenings or deleting versions; publish it again later. ' +
          'Returns 404 MOVIE.NOT_FOUND, 409 MOVIE.SCHEDULED while screenings are running or upcoming, or 422 MOVIE.NOT_PUBLISHED for a draft. ' +
          'Archiving an archived movie returns it unchanged.',
        access: 'movies:manage',
        request: { params },
        response: movieAdminResponseSchema,
        errors: [404, 409, 422],
        handler: ({ params, auth, req }) => controller.archive(params.id, auth, req),
      }),
      route({
        method: 'delete',
        path: '/:id',
        operationId: 'deleteMovie',
        summary: 'Delete a draft movie (admin)',
        description:
          'Returns 404 MOVIE.NOT_FOUND, 409 MOVIE.IN_USE when it has movie versions or any screening references it, cancelled ones included, and 422 MOVIE.NOT_DRAFT for a published or archived movie.',
        access: 'movies:manage',
        request: { params },
        status: 204,
        errors: [404, 409, 422],
        handler: ({ params, auth, req }) => controller.delete(params.id, auth, req),
      }),
    ]),
    defineRoutes('/admin/movies', 'Movie versions', [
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
        handler: ({ params, query }) => controller.listVersions(params.id, query),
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
        handler: ({ params, body, auth, req }) =>
          controller.createVersion(params.id, body, auth, req),
      }),
    ]),
  ];
}
