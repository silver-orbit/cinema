import { defineRoutes, route } from '@/common/http';
import { z } from '@/openapi/zod';
import type { CinemasController } from './cinemas.controller';
import {
  cinemaAdminPageResponseSchema,
  cinemaAdminResponseSchema,
  createCinemaBodySchema,
  listCinemasQuerySchema,
  updateCinemaBodySchema,
} from './cinemas.dto';

// Lower case, because the showtime usage reader keys its Map by PostgreSQL's spelling.
const params = z.object({ id: z.uuid().toLowerCase() });

export function cinemasRoutes(cinemas: CinemasController) {
  return defineRoutes('/cinemas', 'Cinemas', [
    route({
      method: 'get',
      path: '/',
      operationId: 'listCinemas',
      summary: 'List cinemas within caller scope (staff)',
      description:
        'Admins list every cinema; managers and staff only see their assigned cinema. ' +
        'Filters by q (name, slug, street address, ward or province), status and province. ' +
        'Sort by createdAt, name or province.',
      access: 'cinemas:read',
      request: { query: listCinemasQuerySchema },
      response: cinemaAdminPageResponseSchema,
      handler: ({ query, auth }) => cinemas.list(query, auth),
    }),
    route({
      method: 'post',
      path: '/',
      operationId: 'createCinema',
      summary: 'Create a draft cinema (admin)',
      description:
        'Creates a cinema in draft status. Returns 409 CINEMA.SLUG_TAKEN on duplicate slug.',
      access: 'cinemas:manage',
      request: { body: createCinemaBodySchema },
      response: cinemaAdminResponseSchema,
      status: 201,
      errors: [409],
      handler: ({ body, auth, req }) => cinemas.create(body, auth, req),
    }),
    route({
      method: 'get',
      path: '/:id',
      operationId: 'getCinema',
      summary: 'Read a cinema within caller scope (staff)',
      description: 'Returns 404 CINEMA.NOT_FOUND when missing or outside the caller cinema scope.',
      access: 'cinemas:read',
      request: { params },
      response: cinemaAdminResponseSchema,
      errors: [404],
      handler: ({ params, auth }) => cinemas.get(params.id, auth),
    }),
    route({
      method: 'patch',
      path: '/:id',
      operationId: 'updateCinema',
      summary: 'Update cinema details or status (admin)',
      description:
        'Missing fields are kept and null clears phone. Status transitions follow draft → active ↔ inactive → closed; ' +
        'closed is terminal. Returns 404 CINEMA.NOT_FOUND, 409 CINEMA.SLUG_TAKEN, CINEMA.SCHEDULED when deactivating/closing ' +
        'a cinema with running or upcoming screenings, or CINEMA.IN_USE when closing a cinema with assigned employees, ' +
        'and 422 CINEMA.CLOSED or CINEMA.INVALID_STATUS_TRANSITION.',
      access: 'cinemas:manage',
      request: { params, body: updateCinemaBodySchema },
      response: cinemaAdminResponseSchema,
      errors: [404, 409, 422],
      handler: ({ params, body, auth, req }) => cinemas.update(params.id, body, auth, req),
    }),
    route({
      method: 'delete',
      path: '/:id',
      operationId: 'deleteCinema',
      summary: 'Delete a draft cinema (admin)',
      description:
        'Returns 404 CINEMA.NOT_FOUND, 409 CINEMA.IN_USE when referenced by rooms, assigned employees, screenings or other records, ' +
        'and 422 CINEMA.NOT_DRAFT when not in draft status.',
      access: 'cinemas:manage',
      request: { params },
      status: 204,
      errors: [404, 409, 422],
      handler: ({ params, auth, req }) => cinemas.delete(params.id, auth, req),
    }),
  ]);
}
