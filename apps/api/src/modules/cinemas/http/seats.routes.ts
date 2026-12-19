import { defineRoutes, route } from '@/common/http';
import { z } from '@/openapi/zod';
import type { SeatsController } from './seats.controller';
import {
  screeningSeatInventoryResponseSchema,
  seatResponseSchema,
  updateSeatStatusBodySchema,
} from './seats.dto';

const params = z.object({ id: z.uuid().toLowerCase() });

export function catalogSeatRoutes(controller: SeatsController) {
  return defineRoutes('/catalog/showtimes', 'Showtimes', [
    route({
      method: 'get',
      path: '/:id/seats',
      operationId: 'getCatalogShowtimeSeats',
      summary: 'Get seat inventory and availability for a public screening',
      description:
        'Reads the layout version locked on the screening, including inactive seats as unavailable, ' +
        'paid unreleased seats as sold, and unexpired pending/pending_payment holds as held. ' +
        'Returns 404 SEAT.SHOWTIME_NOT_FOUND for hidden or unknown screenings.',
      access: 'public',
      request: { params },
      response: screeningSeatInventoryResponseSchema,
      errors: [404],
      handler: ({ params }) => controller.getScreeningInventory(params.id),
    }),
  ]);
}

export function seatRoutes(controller: SeatsController) {
  return defineRoutes('/seats', 'Seats', [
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
