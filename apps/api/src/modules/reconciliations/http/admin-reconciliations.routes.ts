import { defineRoutes, route } from '@/common/http';
import { noStore } from '@/common/middlewares';
import { lowercaseIdParamsSchema } from '@/common/requests';
import { operator } from '@/modules/audit-logs';
import type { AdminReconciliationsController } from './admin-reconciliations.controller';
import {
  adminReconciliationPageResponseSchema,
  adminReconciliationResponseSchema,
  closeReconciliationBodySchema,
  listAdminReconciliationsQuerySchema,
} from './admin-reconciliations.dto';

export function adminReconciliationsRoutes(controller: AdminReconciliationsController) {
  return defineRoutes('/admin/reconciliations', 'Reconciliations', [
    route({
      method: 'get',
      path: '/',
      operationId: 'listAdminReconciliations',
      summary: 'List payment reconciliation cases',
      description:
        'Newest first. Defaults to status pending. Core enriches bookingCode and cinemaName in a single batch; ' +
        'cases without a matching order keep orderId, bookingCode and cinemaName as null.',
      access: 'payments:reconcile',
      before: [noStore],
      request: { query: listAdminReconciliationsQuerySchema },
      response: adminReconciliationPageResponseSchema,
      errors: [503, 504],
      handler: ({ query, req }) =>
        controller.list(query, typeof req.id === 'string' ? req.id : undefined),
    }),
    route({
      method: 'get',
      path: '/:id',
      operationId: 'getAdminReconciliation',
      summary: 'Read a reconciliation case with customer contact and settlement warning',
      description:
        'Includes the full customer email so an admin can contact the payer. Never returns signatures, raw payloads or checkout URLs. ' +
        'settledPaymentOutcome is applied or refund_pending when Core already processed another receipt on the same payment attempt.',
      access: 'payments:reconcile',
      before: [noStore],
      request: { params: lowercaseIdParamsSchema },
      response: adminReconciliationResponseSchema,
      errors: [404, 503, 504],
      handler: ({ params, req }) =>
        controller.get(params.id, typeof req.id === 'string' ? req.id : undefined),
    }),
    route({
      method: 'post',
      path: '/:id/close',
      operationId: 'closeAdminReconciliation',
      summary: 'Record the outcome of a manual review and close the case',
      description:
        'Does not modify the order or initiate an automatic refund. The resolver comes from the signed-in admin session. ' +
        'When two admins close the same case concurrently, one gets 200 and the other 409 RECONCILIATION.ALREADY_CLOSED. ' +
        'The same admin can send the same decision again after a 504: it returns 200 and the audit is still written once. ' +
        'Writes audit reconciliation.close only after Payment confirms.',
      status: 200,
      access: 'payments:reconcile',
      before: [noStore],
      request: { params: lowercaseIdParamsSchema, body: closeReconciliationBodySchema },
      response: adminReconciliationResponseSchema,
      errors: [404, 409, 503, 504],
      handler: ({ params, body, auth, req }) =>
        controller.close(params.id, body, operator(auth, req)),
    }),
  ]);
}
