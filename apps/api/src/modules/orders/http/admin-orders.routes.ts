import { defineRoutes, route } from '@/common/http';
import { noStore } from '@/common/middlewares';
import type { AdminOrdersController } from './admin-orders.controller';
import {
  adminOrderPageResponseSchema,
  adminOrderPaymentsResponseSchema,
  adminOrderResponseSchema,
  listAdminOrdersQuerySchema,
} from './admin-orders.dto';
import { orderParamsSchema } from './checkout.dto';

export function adminOrdersRoutes(controller: AdminOrdersController) {
  return defineRoutes('/admin/orders', 'Orders', [
    route({
      method: 'get',
      path: '/',
      operationId: 'listAdminOrders',
      summary: 'List orders by booking date',
      description:
        'A manager sees only their cinema; another cinemaId gives an empty page. An admin sees every cinema. ' +
        'Filters by booking date, unlike reports, which use the screening date. Emails are masked. ' +
        'status uses database time, so an order past its deadline counts as expired before cleanup.',
      access: 'orders:read',
      before: [noStore],
      request: { query: listAdminOrdersQuerySchema },
      response: adminOrderPageResponseSchema,
      handler: ({ query, auth }) => controller.list(query, auth),
    }),
    route({
      method: 'get',
      path: '/:id',
      operationId: 'getAdminOrder',
      summary: 'Read an order with its tickets, refunds and timeline',
      description:
        'Reads only. An unknown order and an order of another cinema return the same 404 ORDER.NOT_FOUND. ' +
        'Tickets show the last 4 characters of their code. refund_requested is when the refund was opened, even if the customer still has to enter a bank account.',
      access: 'orders:read',
      before: [noStore],
      request: { params: orderParamsSchema },
      response: adminOrderResponseSchema,
      errors: [404],
      handler: ({ params, auth }) => controller.get(params.id, auth),
    }),
    route({
      method: 'get',
      path: '/:id/payments',
      operationId: 'listAdminOrderPayments',
      summary: 'List payment attempts for an order',
      description:
        'Returns payment attempts newest first, including the transfer note printed on the bank receipt. ' +
        'Admin only. Returns 404 when the order does not exist and 503 when Payment is unavailable.',
      access: 'payments:reconcile',
      before: [noStore],
      request: { params: orderParamsSchema },
      response: adminOrderPaymentsResponseSchema,
      errors: [404, 503, 504],
      handler: ({ params, auth, req }) =>
        controller.listPayments(
          params.id,
          auth,
          typeof req.id === 'string' ? req.id : undefined,
        ),
    }),
  ]);
}
