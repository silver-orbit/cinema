import { defineRoutes, route } from '@/common/http';
import { noStore } from '@/common/middlewares';
import { clientIpKey, createRateLimit, type RateLimitStore } from '@repo/backend';
import { COLLECTION_OPENS_HOURS } from '../services/counter.policy';
import type { AdminCounterController } from './admin-counter.controller';
import { orderParamsSchema } from './checkout.dto';
import {
  concessionCollectionResponseSchema,
  counterOrderResponseSchema,
  lookupCounterOrderBodySchema,
  printableTicketsResponseSchema,
} from './counter.dto';

const HIDDEN =
  'An unknown order and an order of another cinema return the same 404 ORDER.NOT_FOUND. ';

export function adminCounterRoutes(controller: AdminCounterController, store?: RateLimitStore) {
  // The IP limit is higher because the counters of a cinema can share one address.
  const lookupLimits = [
    createRateLimit({ name: 'counter-lookup-ip', limit: 300, windowMs: 60_000, store }),
    createRateLimit({
      name: 'counter-lookup-staff',
      limit: 60,
      windowMs: 60_000,
      key: (req) => req.auth?.userId ?? clientIpKey(req),
      store,
    }),
  ];

  return defineRoutes('/admin/orders', 'Orders', [
    route({
      method: 'post',
      path: '/lookup',
      operationId: 'lookupCounterOrder',
      summary: 'Find an order by booking code at the counter',
      description:
        'POST keeps the booking code out of URLs and logs. Reads only. ' +
        HIDDEN +
        'Never returns the customer name or email, or a ticket code. Limited per staff account and per IP (429).',
      access: 'counter:serve',
      before: [noStore],
      rateLimit: lookupLimits,
      request: { body: lookupCounterOrderBodySchema },
      response: counterOrderResponseSchema,
      status: 200,
      errors: [404],
      handler: ({ body, auth }) => controller.lookup(body, auth),
    }),
    route({
      method: 'get',
      path: '/:id/tickets',
      operationId: 'getPrintableTickets',
      summary: 'Read ticket codes to print paper tickets',
      description:
        'Can be called any number of times: every copy carries the same code, which works once at the door. ' +
        'A used ticket has a null code and cannot be printed again. ' +
        HIDDEN +
        'An order that is not paid returns 409 ORDER.INVALID_STATUS; a paid order without a full set of tickets returns 409 ORDER.TICKETS_NOT_ISSUED.',
      access: 'counter:serve',
      before: [noStore],
      request: { params: orderParamsSchema },
      response: printableTicketsResponseSchema,
      errors: [404, 409],
      handler: ({ params, auth }) => controller.tickets(params.id, auth),
    }),
    route({
      method: 'post',
      path: '/:id/concessions/collect',
      operationId: 'collectOrderConcessions',
      summary: 'Record that the concessions were handed over',
      description:
        'One hand-over for the whole order, before or after its tickets are scanned. When two counters send it together, one gets 200 and the other 409 ORDER.CONCESSIONS_COLLECTED. ' +
        `Allowed from less than ${COLLECTION_OPENS_HOURS} hours before the start until the screening ends, otherwise 422 ORDER.OUTSIDE_COLLECTION_WINDOW. ` +
        HIDDEN +
        'The staff member and time come from the server. No body.',
      access: 'counter:serve',
      before: [noStore],
      request: { params: orderParamsSchema },
      response: concessionCollectionResponseSchema,
      status: 200,
      errors: [404, 409, 422],
      handler: ({ params, auth }) => controller.collect(params.id, auth),
    }),
  ]);
}
