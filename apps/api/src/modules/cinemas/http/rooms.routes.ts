import { defineRoutes, route } from '@/common/http';
import { z } from '@/openapi/zod';
import type { RoomsController } from './rooms.controller';
import {
  createRoomBodySchema,
  listRoomsQuerySchema,
  roomPageResponseSchema,
  roomResponseSchema,
  updateRoomBodySchema,
} from './rooms.dto';

// Lower case, because the showtime usage reader keys its Map by PostgreSQL's spelling.
const params = z.object({ id: z.uuid().toLowerCase() });

const TAG = 'Rooms';

/** Listing and creating hang off the cinema; one room is addressed on its own. */
export function roomsRoutes(rooms: RoomsController) {
  return [
    defineRoutes('/cinemas', TAG, [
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
        handler: ({ params, query, auth }) => rooms.list(params.id, query, auth),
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
        handler: ({ params, body, auth, req }) => rooms.create(params.id, body, auth, req),
      }),
    ]),
    defineRoutes('/rooms', TAG, [
      route({
        method: 'get',
        path: '/:id',
        operationId: 'getRoom',
        summary: 'Read a room within caller scope (staff)',
        description:
          'Returns 404 ROOM.NOT_FOUND when missing or outside the caller cinema scope. ' +
          'Includes the published layout summary and sellable flag.',
        access: 'rooms:read',
        request: { params },
        response: roomResponseSchema,
        errors: [404],
        handler: ({ params, auth }) => rooms.get(params.id, auth),
      }),
      route({
        method: 'patch',
        path: '/:id',
        operationId: 'updateRoom',
        summary: 'Update room details, capabilities or status (admin)',
        description:
          'Status transitions follow draft → active ↔ inactive → closed; closed is terminal. ' +
          'Activating requires a published layout with at least one active seat. ' +
          'Returns 404 ROOM.NOT_FOUND, 409 ROOM.CODE_TAKEN or ROOM.SCHEDULED when deactivating, closing or removing a format required by running/upcoming screenings, ' +
          'and 422 ROOM.CLOSED, ROOM.INVALID_STATUS_TRANSITION, ROOM.NO_PUBLISHED_LAYOUT or ROOM.EMPTY_LAYOUT.',
        access: 'rooms:manage',
        request: { params, body: updateRoomBodySchema },
        response: roomResponseSchema,
        errors: [404, 409, 422],
        handler: ({ params, body, auth, req }) => rooms.update(params.id, body, auth, req),
      }),
      route({
        method: 'delete',
        path: '/:id',
        operationId: 'deleteRoom',
        summary: 'Delete a draft room (admin)',
        description:
          'Returns 404 ROOM.NOT_FOUND, 409 ROOM.IN_USE when referenced by layouts or screenings, ' +
          'and 422 ROOM.CLOSED or ROOM.NOT_DRAFT when not in draft status.',
        access: 'rooms:manage',
        request: { params },
        status: 204,
        errors: [404, 409, 422],
        handler: ({ params, auth, req }) => rooms.delete(params.id, auth, req),
      }),
    ]),
  ];
}
