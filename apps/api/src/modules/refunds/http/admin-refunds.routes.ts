import { defineRoutes, route } from '@/common/http';
import { noStore } from '@/common/middlewares';
import { lowercaseIdParamsSchema } from '@/common/requests';
import { operator } from '@/modules/audit-logs';
import { clientIpKey, createRateLimit, type RateLimitStore } from '@repo/backend';
import type { AdminRefundsController } from './admin-refunds.controller';
import {
  adminRefundPageResponseSchema,
  adminRefundResponseSchema,
  completeRefundBodySchema,
  enterRefundAccountBodySchema,
  failRefundBodySchema,
  listAdminRefundsQuerySchema,
} from './admin-refunds.dto';

const HIDDEN =
  'An unknown refund and a refund of another cinema return the same 404 REFUND.NOT_FOUND. ';

export function adminRefundsRoutes(controller: AdminRefundsController, store?: RateLimitStore) {
  // Slow enough that nobody can guess the 7 digits of a transfer note.
  const accountLimit = createRateLimit({
    name: 'refund-account-staff',
    limit: 10,
    windowMs: 5 * 60_000,
    key: (req) => `${req.auth?.userId ?? clientIpKey(req)}:${String(req.params.id).toLowerCase()}`,
    store,
  });
  const common = {
    access: 'refunds:process' as const,
    before: [noStore],
    response: adminRefundResponseSchema,
  };

  return defineRoutes('/admin/refunds', 'Refunds', [
    route({
      method: 'get',
      path: '/',
      operationId: 'listAdminRefunds',
      summary: 'List refunds waiting for a transfer',
      description:
        'Oldest first. Shows status requested unless status is sent. Staff see only their cinema; another cinemaId gives an empty page. Account numbers are masked.',
      access: 'refunds:process',
      before: [noStore],
      request: { query: listAdminRefundsQuerySchema },
      response: adminRefundPageResponseSchema,
      handler: ({ query, auth }) => controller.list(query, auth),
    }),
    route({
      ...common,
      method: 'get',
      path: '/:id',
      operationId: 'getAdminRefund',
      summary: 'Read a refund with the full account to transfer to',
      description: HIDDEN,
      request: { params: lowercaseIdParamsSchema },
      errors: [404],
      handler: ({ params, auth }) => controller.get(params.id, auth),
    }),
    route({
      ...common,
      method: 'post',
      path: '/:id/complete',
      operationId: 'completeRefund',
      summary: 'Record that the money was sent',
      description:
        HIDDEN +
        'Call after the bank transfer. The amount always comes from the refund. When two staff members send it together, one gets 200 and the other 409 REFUND.INVALID_STATUS. ' +
        'When the customer entered another account in the meantime, 409 REFUND.ACCOUNT_CHANGED records nothing: read the refund again. Queues the refund-completed mail.',
      status: 200,
      request: { params: lowercaseIdParamsSchema, body: completeRefundBodySchema },
      errors: [404, 409],
      handler: ({ params, body, auth, req }) =>
        controller.complete(params.id, body, operator(auth, req)),
    }),
    route({
      ...common,
      method: 'post',
      path: '/:id/fail',
      operationId: 'failRefund',
      summary: 'Report a wrong account',
      description:
        HIDDEN +
        'Moves the refund back to awaiting_account and mails the customer the reason, so they can enter another account. Only a requested refund; otherwise 409 REFUND.INVALID_STATUS.',
      status: 200,
      request: { params: lowercaseIdParamsSchema, body: failRefundBodySchema },
      errors: [404, 409],
      handler: ({ params, body, auth, req }) =>
        controller.fail(params.id, body, operator(auth, req)),
    }),
    route({
      ...common,
      method: 'put',
      path: '/:id/account',
      operationId: 'enterRefundAccount',
      summary: 'Enter an account for a customer who calls or visits',
      description:
        HIDDEN +
        'The customer proves the payment with the transfer note on their bank receipt; a wrong one returns 422 REFUND.TRANSFER_NOTE_MISMATCH and never shows the right one. ' +
        'Only a refund in awaiting_account; otherwise 409 REFUND.INVALID_STATUS. Limited to 10 tries in 5 minutes for each staff account and refund (429). Mails the customer.',
      rateLimit: [accountLimit],
      request: { params: lowercaseIdParamsSchema, body: enterRefundAccountBodySchema },
      errors: [404, 409, 422, 503, 504],
      handler: ({ params, body, auth, req }) =>
        controller.enterAccount(params.id, body, operator(auth, req)),
    }),
  ]);
}
