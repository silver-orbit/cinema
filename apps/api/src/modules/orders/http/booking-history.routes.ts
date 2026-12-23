import { defineRoutes, route } from '@/common/http';
import { noStore } from '@/common/middlewares';
import { createRateLimit, type RateLimitStore } from '@repo/backend';
import {
  bookingDetailResponseSchema,
  bookingHistoryQuerySchema,
  bookingPageResponseSchema,
} from './booking-history.dto';
import type { BookingHistoryController } from './booking-history.controller';
import { orderParamsSchema } from './checkout.dto';

export function bookingHistoryRoutes(controller: BookingHistoryController, store?: RateLimitStore) {
  const limit = createRateLimit({
    name: 'me-orders-read',
    limit: 120,
    windowMs: 60_000,
    key: (req) => req.auth!.userId,
    store,
  });
  return defineRoutes('/me/orders', 'Orders', [
    route({
      method: 'get',
      path: '/',
      operationId: 'listMyOrders',
      summary: 'List my orders, newest first',
      description:
        'Requires a live customer session: a signed-out or revoked session returns 401. ' +
        'Only orders placed while signed in are listed; guest orders with the same email are never merged. ' +
        'Sorted by createdAt then orderId, both descending, so pages stay stable. ' +
        'A pending or pending_payment order past expiresAt reads as expired before cleanup runs. ' +
        'The list never contains tickets, QR codes or contact details. Always sent with Cache-Control: no-store. Reads only.',
      access: 'authenticated',
      checkSessionIfPresent: true,
      before: [noStore],
      rateLimit: [limit],
      request: { query: bookingHistoryQuerySchema },
      response: bookingPageResponseSchema,
      handler: ({ auth, query }) => controller.list(auth.userId, query),
    }),
    route({
      method: 'get',
      path: '/:id',
      operationId: 'getMyOrder',
      summary: 'Read one of my orders with its lines, payment state and tickets',
      description:
        'Requires a live customer session. Another account’s order, a guest order and an unknown id all return the same 404 ORDER.NOT_FOUND. ' +
        'Ticket codes and QR payloads are only returned once the order is paid and every seat has its ticket; ' +
        'availableActions then lists view_tickets and resend_tickets. ' +
        'The response timestamp is the database time used to evaluate status. Always sent with Cache-Control: no-store. Reads only.',
      access: 'authenticated',
      checkSessionIfPresent: true,
      before: [noStore],
      rateLimit: [limit],
      request: { params: orderParamsSchema },
      response: bookingDetailResponseSchema,
      errors: [404],
      handler: ({ auth, params }) => controller.get(auth.userId, params.id),
    }),
  ]);
}
