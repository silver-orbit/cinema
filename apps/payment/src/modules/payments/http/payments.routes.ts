import { createPaymentBodySchema } from '@repo/backend';
import type { RequestHandler } from 'express';
import type { PaymentsController } from './payments.controller';

/** POST /api/v1/payments. Mounted after `requireServiceToken` (aud=payment, scope=payments:create). */
export function createPaymentHandler(controller: PaymentsController): RequestHandler {
  return async (req, res) => {
    const body = createPaymentBodySchema.parse(req.body);
    res.status(200).json(await controller.create(body));
  };
}
