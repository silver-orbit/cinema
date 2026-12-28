import { defineRoutes, route } from '@/common/http';
import { lowercaseIdParamsSchema as params } from '@/common/requests';
import type { AdminSeatsController } from './admin-seats.controller';
import { seatResponseSchema, updateSeatStatusBodySchema } from './seats.dto';

export function adminSeatsRoutes(controller: AdminSeatsController) {
  return defineRoutes('/admin/seats', 'Seats', [
    route({
      method: 'patch',
      path: '/:id/status',
      operationId: 'updateSeatStatus',
      summary: 'Activate or deactivate a seat (admin)',
      description:
        'Accepts only status (active or inactive); structural edits are rejected with 400. ' +
        'Returns 404 SEAT.NOT_FOUND when missing or outside caller cinema scope, ' +
        '409 SEAT.CLOSED when the cinema or room is closed, ' +
        '409 SEAT.IN_USE when deactivating a seat with active holds or sold tickets, or ' +
        '409 SEAT.MISSING_PRICE when activating a seat whose type lacks a base price on a published screening on sale.',
      access: 'seats:manage',
      request: { params, body: updateSeatStatusBodySchema },
      response: seatResponseSchema,
      errors: [404, 409],
      handler: ({ params, body, auth, req }) => controller.updateStatus(params.id, body, auth, req),
    }),
  ]);
}
