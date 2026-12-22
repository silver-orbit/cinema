import { defineRoutes, route } from '@/common/http';
import type { AdminShowtimesController } from './admin-showtimes.controller';
import {
  MAX_BULK_SHOWTIMES,
  bulkCreateShowtimesBodySchema,
  bulkShowtimeIdsBodySchema,
  bulkCancelShowtimesBodySchema,
  bulkShowtimesResponseSchema,
  cancelShowtimeBodySchema,
  createShowtimeBodySchema,
  listShowtimesQuerySchema,
  previewPricesResponseSchema,
  salesWindowBodySchema,
  showtimeResponseSchema,
  showtimeSchedulePageResponseSchema,
  showtimeScheduleResponseSchema,
  updateShowtimeBodySchema,
} from './showtimes.dto';

import { lowercaseIdParamsSchema as params } from '@/common/requests';

const batchDescription = `Atomic batch of up to ${MAX_BULK_SHOWTIMES} screenings. IDs follow input order. Error fields use zero-based indices. Missing or inaccessible resources return 404 without resourceId. `;

export function adminShowtimesRoutes(controller: AdminShowtimesController) {
  return defineRoutes('/admin/showtimes', 'Showtimes', [
    route({
      method: 'post',
      path: '/bulk',
      operationId: 'createShowtimes',
      summary: 'Create draft screenings',
      description:
        batchDescription +
        'Send one item per screening. Room overlaps and duplicate starts return 409. Preflight errors identify items.i.startAt. A database conflict during insertion targets items.0.startAt for one item or items for multiple items.',
      access: 'showtimes:manage',
      request: { body: bulkCreateShowtimesBodySchema },
      response: bulkShowtimesResponseSchema,
      status: 201,
      errors: [404, 409, 422],
      handler: ({ body, auth, req }) => controller.createMany(body.items, auth, req),
    }),
    route({
      method: 'post',
      path: '/bulk/publish',
      operationId: 'publishShowtimes',
      summary: 'Publish drafts with complete pricing',
      description:
        batchDescription +
        'Only future drafts with prices for every active seat type can be published. Changes to the room, movie version, start time, preroll or sales opening between the initial read and the lock reject the batch with SHOWTIME.INVALID_STATUS at ids.i.',
      access: 'showtimes:manage',
      request: { body: bulkShowtimeIdsBodySchema },
      response: bulkShowtimesResponseSchema,
      status: 200,
      errors: [404, 409, 422],
      handler: ({ body, auth, req }) => controller.publishMany(body.ids, auth, req),
    }),
    route({
      method: 'post',
      path: '/bulk/cancel',
      operationId: 'cancelShowtimes',
      summary: 'Cancel future screenings without active bookings',
      description:
        batchDescription +
        'A single held or sold seat blocks the entire batch with 409 SHOWTIME.HAS_BOOKINGS.',
      access: 'showtimes:manage',
      request: { body: bulkCancelShowtimesBodySchema },
      response: bulkShowtimesResponseSchema,
      status: 200,
      errors: [404, 409],
      handler: ({ body, auth, req }) => controller.cancelMany(body, auth, req),
    }),
    route({
      method: 'post',
      path: '/bulk/delete',
      operationId: 'deleteShowtimes',
      summary: 'Delete draft screenings',
      description: batchDescription + 'Only drafts can be deleted, including past drafts.',
      access: 'showtimes:manage',
      request: { body: bulkShowtimeIdsBodySchema },
      response: bulkShowtimesResponseSchema,
      status: 200,
      errors: [404, 409],
      handler: ({ body, auth, req }) => controller.deleteMany(body.ids, auth, req),
    }),
    route({
      method: 'get',
      path: '/',
      operationId: 'listShowtimes',
      summary: 'List screenings of every status (staff)',
      description:
        'from and to are inclusive business dates at most 31 days apart. Filters by cinemaId, roomId, movieId and status; ordered by start time. ' +
        'Staff and managers only see their own cinema. Each item names its cinema, room, movie, version and layout version.',
      access: 'showtimes:read',
      request: { query: listShowtimesQuerySchema },
      response: showtimeSchedulePageResponseSchema,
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
      response: showtimeScheduleResponseSchema,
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
        'Returns 404 outside scope, 409 SHOWTIME.INVALID_STATUS for a published or cancelled screening (cancel it instead), 409 SHOWTIME.SCHEDULE_CONFLICT for room overlap or SHOWTIME.DUPLICATE_START for the same version starting at the same cinema and instant and 422 for invalid time, room, version or format.',
      access: 'showtimes:manage',
      request: { params, body: updateShowtimeBodySchema },
      response: showtimeResponseSchema,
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
      response: previewPricesResponseSchema,
      errors: [404, 422],
      handler: ({ params, auth }) => controller.previewPrices(params.id, auth),
    }),
    route({
      method: 'post',
      path: '/',
      operationId: 'createShowtime',
      summary: 'Schedule a draft screening',
      description:
        'Admin or manager of this cinema. Use a future five-minute mark with UTC offset. Preroll defaults to 10 minutes. The room stays reserved through cleanup. Returns 404 for missing or inaccessible resources, 409 SHOWTIME.SCHEDULE_CONFLICT for room overlap or SHOWTIME.DUPLICATE_START for the same version starting at the same cinema and instant and 422 for invalid time, format or catalog state.',
      access: 'showtimes:manage',
      request: { body: createShowtimeBodySchema },
      response: showtimeResponseSchema,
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
        'Check all active seat prices. Default sales opening is 05:00 in Vietnam three days before the business date. Returns 404 outside scope, 409 SHOWTIME.INVALID_STATUS if the draft status or schedule changes while acquiring locks, or 422 for invalid resources, time or SHOWTIME.MISSING_PRICE.',
      access: 'showtimes:manage',
      request: { params },
      response: showtimeResponseSchema,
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
      request: { params, body: salesWindowBodySchema },
      response: showtimeResponseSchema,
      errors: [404, 409, 422],
      handler: ({ params, body, auth, req }) =>
        controller.changeSalesWindow(params.id, body.salesOpenAt, auth, req),
    }),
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
      request: { params, body: cancelShowtimeBodySchema },
      response: showtimeResponseSchema,
      errors: [404, 409],
      handler: ({ params, body, auth, req }) => controller.cancel(params.id, body, auth, req),
    }),
  ]);
}
