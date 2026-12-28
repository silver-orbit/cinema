import { defineRoutes, route } from '@/common/http';
import { noStore } from '@/common/middlewares';
import { lowercaseIdParamsSchema } from '@/common/requests';
import { clientIpKey, createRateLimit, type RateLimitStore } from '@repo/backend';
import { CHECK_IN_OPENS_MINUTES } from '../services/tickets.policy';
import type { AdminTicketsController } from './admin-tickets.controller';
import {
  checkInTicketBodySchema,
  ticketCheckInResponseSchema,
  verifyTicketBodySchema,
  verifyTicketResponseSchema,
} from './tickets.dto';

const WINDOW = `from ${CHECK_IN_OPENS_MINUTES} minutes before the start until the screening ends`;

export function adminTicketsRoutes(controller: AdminTicketsController, store?: RateLimitStore) {
  // The IP limit is higher because every scanner of a cinema can share one address.
  const limits = (name: string) => [
    createRateLimit({ name: `${name}-ip`, limit: 600, windowMs: 60_000, store }),
    createRateLimit({
      name: `${name}-staff`,
      limit: 120,
      windowMs: 60_000,
      key: (req) => req.auth?.userId ?? clientIpKey(req),
      store,
    }),
  ];

  return defineRoutes('/admin/tickets', 'Tickets', [
    route({
      method: 'post',
      path: '/verify',
      operationId: 'verifyTicket',
      summary: 'Check a scanned or typed ticket without using it',
      description:
        'Reads only. Every scan returns 200 with a result, checked in this order: cinema, cancelled, already used, screening, time. ' +
        `valid means the guest can enter: ${WINDOW}. ` +
        'An unknown or malformed code and a ticket of another cinema all return not_found; a booking code or order ID returns not_a_ticket. ' +
        'Never returns the full ticket code, order or customer. Limited per staff account and per IP (429).',
      access: 'tickets:check-in',
      before: [noStore],
      rateLimit: limits('tickets-verify'),
      request: { body: verifyTicketBodySchema },
      response: verifyTicketResponseSchema,
      handler: ({ body, auth }) => controller.verify(body, auth),
    }),
    route({
      method: 'post',
      path: '/:id/check-in',
      operationId: 'checkInTicket',
      summary: 'Let the guest in and mark the ticket used',
      description:
        'Checks every condition again, whatever an earlier scan said. A ticket works once: when two scanners send it together, one gets 200 and the other 409 TICKET.ALREADY_USED. ' +
        'A couple seat is one ticket and one scan for everyone on it. ' +
        `Allowed ${WINDOW}, otherwise 422 TICKET.OUTSIDE_CHECK_IN_WINDOW. ` +
        'An unknown ticket and a ticket of another cinema return the same 404 TICKET.NOT_FOUND. Limited per staff account and per IP (429).',
      access: 'tickets:check-in',
      before: [noStore],
      rateLimit: limits('tickets-check-in'),
      request: { params: lowercaseIdParamsSchema, body: checkInTicketBodySchema },
      response: ticketCheckInResponseSchema,
      errors: [404, 409, 422],
      handler: ({ params, body, auth }) => controller.checkIn(params.id, body, auth),
    }),
  ]);
}
