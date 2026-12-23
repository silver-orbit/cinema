import { defineRoutes, route } from '@/common/http';
import type { AdminSeatTypesController } from './admin-seat-types.controller';
import {
  createSeatTypeBodySchema,
  listSeatTypesQuerySchema,
  seatTypePageResponseSchema,
  seatTypeParamsSchema,
  seatTypeResponseSchema,
  updateSeatTypeBodySchema,
} from './seat-types.dto';

export function adminSeatTypesRoutes(seatTypes: AdminSeatTypesController) {
  return defineRoutes('/admin/seat-types', 'Seat types', [
    route({
      method: 'get',
      path: '/',
      operationId: 'listSeatTypes',
      summary: 'List seat types (staff)',
      description:
        'Filters by q (code or name), width and maxOccupancy. Sort by code, name, width, maxOccupancy or createdAt.',
      access: 'seat-types:read',
      request: { query: listSeatTypesQuerySchema },
      response: seatTypePageResponseSchema,
      handler: ({ query }) => seatTypes.list(query),
    }),
    route({
      method: 'post',
      path: '/',
      operationId: 'createSeatType',
      summary: 'Create a seat type (admin)',
      description:
        'Normalizes `code` to upper case. `width` (grid cells) and `maxOccupancy` (guests) are independent integers from 1 to 4. ' +
        'Returns 409 SEAT_TYPE.CODE_TAKEN when the code already exists.',
      access: 'seat-types:manage',
      request: { body: createSeatTypeBodySchema },
      response: seatTypeResponseSchema,
      status: 201,
      errors: [409],
      handler: ({ body, auth, req }) => seatTypes.create(body, auth, req),
    }),
    route({
      method: 'patch',
      path: '/:code',
      operationId: 'updateSeatType',
      summary: 'Update seat type name or dimensions (admin)',
      description:
        '`code` is immutable. `name` can always be updated; changing `width` or `maxOccupancy` when seats already use this type ' +
        'returns 409 SEAT_TYPE.IN_USE. Unknown codes return 404 SEAT_TYPE.NOT_FOUND.',
      access: 'seat-types:manage',
      request: { params: seatTypeParamsSchema, body: updateSeatTypeBodySchema },
      response: seatTypeResponseSchema,
      errors: [404, 409],
      handler: ({ params, body, auth, req }) => seatTypes.update(params.code, body, auth, req),
    }),
    route({
      method: 'delete',
      path: '/:code',
      operationId: 'deleteSeatType',
      summary: 'Delete an unused seat type (admin)',
      description:
        'Returns 404 SEAT_TYPE.NOT_FOUND when missing, or 409 SEAT_TYPE.IN_USE when referenced by room layout seats or price lists.',
      access: 'seat-types:manage',
      request: { params: seatTypeParamsSchema },
      status: 204,
      errors: [404, 409],
      handler: ({ params, auth, req }) => seatTypes.delete(params.code, auth, req),
    }),
  ]);
}
