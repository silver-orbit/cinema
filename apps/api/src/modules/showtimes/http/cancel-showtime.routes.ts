import { defineRoutes, route } from '@/common/http';
import { z } from '@/openapi/zod';
import type { CancelShowtimeController } from './cancel-showtime.controller';
import { cancelShowtimeBody } from './cancel-showtime.dto';
import { showtimeResponse } from './showtimes.dto';

const params = z.object({ id: z.uuid().toLowerCase() });

export function cancelShowtimeRoutes(controller: CancelShowtimeController) {
  return defineRoutes('/showtimes', 'Showtimes', [
    route({
      method: 'post',
      path: '/:id/cancel',
      operationId: 'cancelShowtime',
      summary: 'Cancel a published screening before it starts',
      description:
        'Admin or manager of the screening cinema. Keeps the screening, its layout and history, records the reason, note and server time, and frees the room slot. ' +
        'Returns 404 SHOWTIME.NOT_FOUND outside scope, 409 SHOWTIME.INVALID_STATUS for a draft (delete it instead) or an already cancelled screening, ' +
        '409 SHOWTIME.ALREADY_STARTED once it has started and 409 SHOWTIME.HAS_BOOKINGS while seats are held or sold. Never refunds or deletes orders.',
      access: 'showtimes:manage',
      request: { params, body: cancelShowtimeBody },
      response: showtimeResponse,
      errors: [404, 409],
      handler: ({ params, body, auth, req }) => controller.cancel(params.id, body, auth, req),
    }),
  ]);
}
