import { defineRoutes, route } from '@/common/http';
import { lowercaseIdParamsSchema as params } from '@/common/requests';
import type { AdminCinemasController } from './admin-cinemas.controller';
import {
  cinemaAdminPageResponseSchema,
  cinemaAdminResponseSchema,
  createCinemaBodySchema,
  listCinemasQuerySchema,
  updateCinemaBodySchema,
} from './cinemas.dto';
import {
  createRoomBodySchema,
  listRoomsQuerySchema,
  roomPageResponseSchema,
  roomResponseSchema,
} from './rooms.dto';

export function adminCinemasRoutes(controller: AdminCinemasController) {
  return [
    defineRoutes('/admin/cinemas', 'Cinemas', [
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
        handler: ({ query, auth }) => controller.list(query, auth),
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
        handler: ({ body, auth, req }) => controller.create(body, auth, req),
      }),
      route({
        method: 'get',
        path: '/:id',
        operationId: 'getCinema',
        summary: 'Read a cinema within caller scope (staff)',
        description:
          'Returns 404 CINEMA.NOT_FOUND when missing or outside the caller cinema scope.',
        access: 'cinemas:read',
        request: { params },
        response: cinemaAdminResponseSchema,
        errors: [404],
        handler: ({ params, auth }) => controller.get(params.id, auth),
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
        handler: ({ params, body, auth, req }) => controller.update(params.id, body, auth, req),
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
        handler: ({ params, auth, req }) => controller.delete(params.id, auth, req),
      }),
    ]),
    defineRoutes('/admin/cinemas', 'Rooms', [
      route({
        method: 'get',
        path: '/:id/rooms',
        operationId: 'listRooms',
        summary: 'List rooms of a cinema within caller scope (staff)',
        description:
          'Returns 404 ROOM.NOT_FOUND when the cinema does not exist or is outside the caller cinema scope. ' +
          'Includes the published layout summary if available and whether the room is sellable.',
        access: 'rooms:read',
        request: { params, query: listRoomsQuerySchema },
        response: roomPageResponseSchema,
        errors: [404],
        handler: ({ params, query, auth }) => controller.listRooms(params.id, query, auth),
      }),
      route({
        method: 'post',
        path: '/:id/rooms',
        operationId: 'createRoom',
        summary: 'Create a draft room in a cinema (admin)',
        description:
          'Creates a room in draft status with an uppercased code unique among non-closed rooms in the cinema. ' +
          'Returns 404 ROOM.NOT_FOUND, 409 ROOM.CODE_TAKEN, or 422 ROOM.CLOSED when the cinema is closed.',
        access: 'rooms:manage',
        request: { params, body: createRoomBodySchema },
        response: roomResponseSchema,
        status: 201,
        errors: [404, 409, 422],
        handler: ({ params, body, auth, req }) => controller.createRoom(params.id, body, auth, req),
      }),
    ]),
  ];
}
