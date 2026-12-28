import {
  paymentAttemptSchema,
  paymentEventHistorySchema,
  paymentAttemptsQuerySchema,
  paymentEventsQuerySchema,
} from '@repo/backend';
import type { Endpoint, InternalRoute } from '@repo/backend/internal-http';
import { paginatedResponseSchema, PaginatedResponse } from '@repo/contracts';
import type { HistoryRepository } from '../model/history.repository';

const common = { method: 'get', scope: 'payments:read', status: 200, errors: [] } as const;
const attempts = {
  ...common,
  path: '/internal/payments',
  operationId: 'listPaymentAttempts',
  summary: 'List attempts for an order',
  query: paymentAttemptsQuerySchema,
  response: paginatedResponseSchema(paymentAttemptSchema),
} satisfies InternalRoute;
const events = {
  ...common,
  path: '/internal/payment-events',
  operationId: 'listPaymentEvents',
  summary: 'List provider event and relay results',
  query: paymentEventsQuerySchema,
  response: paginatedResponseSchema(paymentEventHistorySchema),
} satisfies InternalRoute;
export const historyRoutes = [attempts, events];
export function historyEndpoints(history: HistoryRepository): Endpoint[] {
  return [
    {
      route: attempts,
      handler: async (req, res) => {
        res
          .set('Cache-Control', 'no-store')
          .json(PaginatedResponse.of(await history.attempts(attempts.query.parse(req.query))));
      },
    },
    {
      route: events,
      handler: async (req, res) => {
        res
          .set('Cache-Control', 'no-store')
          .json(PaginatedResponse.of(await history.events(events.query.parse(req.query))));
      },
    },
  ];
}
