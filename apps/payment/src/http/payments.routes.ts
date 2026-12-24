import { createPaymentBodySchema } from '@repo/backend';
import type { Endpoint, InternalRoute } from '@repo/backend/internal-http';
import type { PaymentsController } from './payments.controller';
import { createPaymentResponseSchema } from './payments.dto';

export const paymentsRoute = {
  method: 'post',
  path: '/internal/payments',
  scope: 'payments:create',
  operationId: 'createPayment',
  summary: 'Create or reuse a checkout link',
  body: createPaymentBodySchema,
  response: createPaymentResponseSchema,
  status: 200,
  errors: [409, 422, 503, 504],
} satisfies InternalRoute;

export function paymentsEndpoint(controller: PaymentsController): Endpoint {
  const route = paymentsRoute;
  return {
    route,
    handler: async (req, res) => {
      const body = route.body.parse(req.body);
      res.status(route.status).json(await controller.create(body));
    },
  };
}
