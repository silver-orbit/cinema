import { defineRoutes, route } from '@/common/http';
import { noStore, requireAllowedOrigin } from '@/common/middlewares';
import { clientIpKey, createRateLimit, type RateLimitStore } from '@repo/backend';
import { resendTicketsHeadersSchema } from '@repo/contracts';
import { RESEND_LIMIT, RESEND_WINDOW_SECONDS } from '../services/ticket-resend.service';
import { bookingLookupCookiesSchema } from './booking-lookup.dto';
import { orderParamsSchema } from './checkout.dto';
import type { TicketResendController } from './ticket-resend.controller';
import { ticketEmailReceiptResponseSchema } from './ticket-resend.dto';

export function ticketResendRoutes(
  controller: TicketResendController,
  origins: readonly string[],
  store?: RateLimitStore,
) {
  return defineRoutes('/orders', 'Orders', [
    route({
      method: 'post',
      path: '/:id/tickets/resend',
      operationId: 'resendOrderTickets',
      summary: 'Email the issued tickets of my order again',
      description:
        'Requires an allowed Origin and either a live customer session (Bearer token) or the booking_lookup cookie from POST /orders/lookup/verify; otherwise 401. Staff and admin accounts get 403. ' +
        'The email always goes to the address saved on the order; the request never names a recipient. ' +
        'Another owner’s order, an order outside the verified email (or booking code) and an unknown id all return the same 404 ORDER.NOT_FOUND. ' +
        'An order without a full set of tickets, or with every ticket already used, returns 409 ORDER.TICKETS_NOT_ISSUED. Used tickets are left out of the email. ' +
        `Each order can be resent ${RESEND_LIMIT} times per ${RESEND_WINDOW_SECONDS / 60} minutes (429 with Retry-After). ` +
        'Send a new Idempotency-Key for each resend. Retrying with the same key returns the same requestId and sends one email; the same key on another order returns 409 ORDER.IDEMPOTENCY_CONFLICT. ' +
        '202 means Core saved the request and will hand it to Notification with the ticket codes already issued, not that the email arrived.',
      access: 'optional',
      checkSessionIfPresent: true,
      before: [noStore, requireAllowedOrigin(origins)],
      status: 202,
      rateLimit: [
        createRateLimit({
          name: 'order-tickets-resend',
          limit: 20,
          windowMs: 10 * 60_000,
          key: (req) => req.auth?.userId ?? clientIpKey(req),
          store,
        }),
      ],
      request: {
        params: orderParamsSchema,
        headers: resendTicketsHeadersSchema,
        cookies: bookingLookupCookiesSchema,
      },
      response: ticketEmailReceiptResponseSchema,
      errors: [403, 404, 409],
      handler: ({ params, headers, auth, cookies }) =>
        controller.resend(params.id, headers['idempotency-key'], auth, cookies),
    }),
  ]);
}
