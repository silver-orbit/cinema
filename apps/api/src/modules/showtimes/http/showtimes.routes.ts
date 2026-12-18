import { defineRoutes, route } from '@/common/http';
import { z } from '@/openapi/zod';
import type { ShowtimesController } from './showtimes.controller';
import {
  publicPricesResponse,
  previewPricesResponse,
  createShowtimeBody,
  listShowtimesQuery,
  showtimeSchedulePageResponse,
  showtimeScheduleResponse,
  updateShowtimeBody,
  salesWindowBody,
  showtimeResponse,
} from './showtimes.dto';

const params = z.object({ id: z.uuid().toLowerCase() });
export function catalogPriceRoutes(controller: ShowtimesController) {
  return defineRoutes('/catalog/showtimes', 'Showtimes', [
    route({
      method: 'get',
      path: '/:id/prices',
      operationId: 'getPublicShowtimePrices',
      summary: 'Get ticket prices by seat type',
      description:
        'Published screenings are visible before sales open and until sales close. Amounts are per whole seat in VND. Returns 404 for hidden screenings and 422 PRICING.NO_MATCH for a missing base price.',
      access: 'public',
      request: { params },
      response: publicPricesResponse,
      errors: [404, 422],
      handler: ({ params }) => controller.publicPrices(params.id),
    }),
  ]);
}

export function showtimesRoutes(controller: ShowtimesController) {
  return defineRoutes('/showtimes', 'Showtimes', [
    route({
      method: 'get',
      path: '/',
      operationId: 'listShowtimes',
      summary: 'List screenings of every status (staff)',
      description:
        'from and to are inclusive business dates at most 31 days apart. Filters by cinemaId, roomId, movieId and status; ordered by start time. ' +
        'Staff and managers only see their own cinema. Each item names its cinema, room, movie, version and layout version.',
      access: 'showtimes:read',
      request: { query: listShowtimesQuery },
      response: showtimeSchedulePageResponse,
      handler: ({ query, auth }) => controller.list(query, auth),
    }),
    route({
      method: 'get',
      path: '/:id',
      operationId: 'getShowtime',
      summary: 'Read a screening of any status (staff)',
      description:
        'Returns 404 SHOWTIME.NOT_FOUND for a missing screening or one outside your cinema.',
      access: 'showtimes:read',
      request: { params },
      response: showtimeScheduleResponse,
      errors: [404],
      handler: ({ params, auth }) => controller.get(params.id, auth),
    }),
    route({
      method: 'patch',
      path: '/:id',
      operationId: 'updateShowtime',
      summary: 'Edit a draft screening',
      description:
        'Missing fields are kept; salesOpenAt null clears it. The room, version and times are checked again as when scheduling, and end, cleanup, sales close and business date are recalculated from the current movie duration. ' +
        'Returns 404 outside scope, 409 SHOWTIME.INVALID_STATUS for a published or cancelled screening (cancel it instead), 409 SHOWTIME.SCHEDULE_CONFLICT for overlap and 422 for invalid time, room, version or format.',
      access: 'showtimes:manage',
      request: { params, body: updateShowtimeBody },
      response: showtimeResponse,
      errors: [404, 409, 422],
      handler: ({ params, body, auth, req }) => controller.update(params.id, body, auth, req),
    }),
    route({
      method: 'delete',
      path: '/:id',
      operationId: 'deleteShowtime',
      summary: 'Delete a draft screening',
      description:
        'Returns 404 outside scope and 409 SHOWTIME.INVALID_STATUS for a published or cancelled screening; cancel a published one instead.',
      access: 'showtimes:manage',
      request: { params },
      status: 204,
      errors: [404, 409],
      handler: ({ params, auth, req }) => controller.delete(params.id, auth, req),
    }),
    route({
      method: 'get',
      path: '/:id/prices',
      operationId: 'previewShowtimePrices',
      summary: 'Preview stored ticket prices and components',
      description:
        'Includes drafts. Format surcharges already include occupancy. Returns 404 outside cinema scope and 422 PRICING.NO_MATCH for a missing base price.',
      access: 'prices:read',
      request: { params },
      response: previewPricesResponse,
      errors: [404, 422],
      handler: ({ params, auth }) => controller.previewPrices(params.id, auth),
    }),
    route({
      method: 'post',
      path: '/',
      operationId: 'createShowtime',
      summary: 'Schedule a draft screening',
      description:
        'Admin or manager of this cinema. Use a future five-minute mark with UTC offset. Preroll defaults to 10 minutes. The room stays reserved through cleanup. Returns 404 for missing or inaccessible resources, 409 SHOWTIME.SCHEDULE_CONFLICT for overlap and 422 for invalid time, format or catalog state.',
      access: 'showtimes:manage',
      request: { body: createShowtimeBody },
      response: showtimeResponse,
      status: 201,
      errors: [404, 409, 422],
      handler: ({ body, auth, req }) => controller.create(body, auth, req),
    }),
    route({
      method: 'post',
      path: '/:id/publish',
      operationId: 'publishShowtime',
      summary: 'Publish a draft with the latest room layout',
      description:
        'Check all active seat prices. Default sales opening is 05:00 in Vietnam three days before the business date. Returns 404 outside scope, 409 SHOWTIME.INVALID_STATUS or 422 for invalid resources, time or SHOWTIME.MISSING_PRICE.',
      access: 'showtimes:manage',
      request: { params },
      response: showtimeResponse,
      errors: [404, 409, 422],
      handler: ({ params, auth, req }) => controller.publish(params.id, auth, req),
    }),
    route({
      method: 'patch',
      path: '/:id/sales-window',
      operationId: 'updateShowtimeSalesWindow',
      summary: 'Change the opening time before sales begin',
      description:
        'Send null to clear a draft or restore the published default. Returns 404 outside scope, 409 SHOWTIME.SALES_LOCKED or SHOWTIME.INVALID_STATUS, and 422 SHOWTIME.INVALID_TIME when opening at or after start.',
      access: 'showtimes:manage',
      request: { params, body: salesWindowBody },
      response: showtimeResponse,
      errors: [404, 409, 422],
      handler: ({ params, body, auth, req }) =>
        controller.changeSalesWindow(params.id, body.salesOpenAt, auth, req),
    }),
  ]);
}
