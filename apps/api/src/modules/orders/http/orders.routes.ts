import { defineRoutes, route } from '@/common/http';
import { noStore, requireAllowedOrigin } from '@/common/middlewares';
import { clientIpKey, createRateLimit, type RateLimitStore } from '@repo/backend';
import { createOrderSchema, editOrderSchema } from '@repo/contracts';
import type { Request } from 'express';
import {
  checkoutResponseSchema,
  orderTicketsResponseSchema,
  createOrderHeadersSchema,
  orderParamsSchema,
  orderReceiptResponseSchema,
  orderVersionQuerySchema,
} from './checkout.dto';
import { confirmOrderPaymentSchema, orderPaymentResponseSchema } from './order-payment.dto';
import {
  GUEST_SESSION_COOKIE,
  guestSessionCookiesSchema,
  guestSessionHeaders,
  resolveOwner,
} from './order-session';
import type { OrdersController } from './orders.controller';

function ownerRateLimitKey(req: Request) {
  const owner = resolveOwner(req.auth, guestSessionCookiesSchema.parse(req.cookies ?? {}));
  return owner?.userId ?? owner?.guestSessionHash ?? clientIpKey(req);
}

const MUTATIONS = { CREATE: 'create', EDIT: 'edit', CANCEL: 'cancel' } as const;
type Mutation = (typeof MUTATIONS)[keyof typeof MUTATIONS];
const mutationWindowMs = 5 * 60_000;
const paymentWindowMs = 60_000;

export function ordersRoutes(
  controller: OrdersController,
  origins: readonly string[],
  store?: RateLimitStore,
) {
  const writeMiddleware = [noStore, requireAllowedOrigin(origins)];
  const orderRequest = { params: orderParamsSchema, cookies: guestSessionCookiesSchema };

  function mutationLimits(action: Mutation) {
    return [
      createRateLimit({
        name: 'orders-' + action + '-ip',
        limit: 10,
        windowMs: mutationWindowMs,
        store,
      }),
      createRateLimit({
        name: 'orders-' + action + '-owner',
        limit: 5,
        windowMs: mutationWindowMs,
        store,
        key: ownerRateLimitKey,
      }),
    ];
  }
  return defineRoutes('/orders', 'Orders', [
    route({
      method: 'get',
      path: '/:id',
      operationId: 'getOrderCheckout',
      summary: 'Read the current bill of my order (customer or guest)',
      description:
        `A signed-in customer reads with the Bearer token; a guest reads with the \`${GUEST_SESSION_COOKIE}\` cookie set by POST /orders/guest-session. ` +
        'The owner is never taken from the URL. Another owner, an unknown id and a missing or malformed session all return the same 404 ORDER.NOT_FOUND. ' +
        'Amounts and lines come from what the order saved, not current prices. ' +
        'The response timestamp is the database time used to evaluate status: a pending or pending_payment order past expiresAt reads as expired before cleanup runs; paid stays paid. ' +
        'Always sent with Cache-Control: no-store. Reads only.',
      access: 'optional',
      checkSessionIfPresent: true,
      before: [noStore],
      rateLimit: [
        createRateLimit({
          name: 'orders-read',
          limit: 120,
          windowMs: 60_000,
          key: (req) => req.auth?.userId ?? clientIpKey(req),
          store,
        }),
      ],
      request: orderRequest,
      response: checkoutResponseSchema,
      errors: [403, 404],
      handler: ({ params, auth, cookies }) => controller.get(params.id, auth, cookies),
    }),
    route({
      method: 'get',
      path: '/:id/tickets',
      operationId: 'getOrderTickets',
      summary: 'Read issued tickets for the checkout owner',
      access: 'optional',
      checkSessionIfPresent: true,
      before: [noStore],
      rateLimit: [
        createRateLimit({
          name: 'order-tickets',
          limit: 60,
          windowMs: 60000,
          key: ownerRateLimitKey,
          store,
        }),
      ],
      request: orderRequest,
      response: orderTicketsResponseSchema,
      errors: [403, 404],
      handler: ({ params, auth, cookies }) => controller.tickets(params.id, auth, cookies),
    }),
    route({
      method: 'post',
      path: '/guest-session',
      operationId: 'startGuestSession',
      summary: 'Initialize a guest checkout session before creating an order',
      description:
        'Requires an allowed Origin. Keeps an existing valid cookie. No seats are reserved.',
      access: 'public',
      before: writeMiddleware,
      status: 204,
      errors: [403],
      rateLimit: [
        createRateLimit({ name: 'orders-guest-ip', limit: 10, windowMs: mutationWindowMs, store }),
      ],
      request: { cookies: guestSessionCookiesSchema },
      responseHeaders: guestSessionHeaders,
      handler: ({ cookies, res }) => controller.guestSession(cookies, res),
    }),
    route({
      method: 'post',
      path: '/',
      operationId: 'createOrder',
      summary: 'Create a pending bill and reserve its seats',
      description:
        'Requires an allowed Origin and a customer Bearer token or guest_session cookie. New online orders must be created before orderCreationDeadline (10 minutes before sales close). Bills are held for 3 minutes. Select up to 8 seats and 20 portions, up to 10,000,000 VND per order (422 ORDER.INVALID_TOTAL above the limit). The same Idempotency-Key and selection return the original order without extending the deadline. A conflict returns 409 with errors[].resourceId for occupied seats or the caller’s existing open order. Selections that newly isolate a single empty seat return 422 ORDER.ORPHAN_SEAT with errors[].resourceId for each orphaned seat.',
      access: 'optional',
      checkSessionIfPresent: true,
      before: writeMiddleware,
      status: 201,
      errors: [403, 404, 409, 422],
      rateLimit: mutationLimits(MUTATIONS.CREATE),
      request: {
        headers: createOrderHeadersSchema,
        body: createOrderSchema,
        cookies: guestSessionCookiesSchema,
      },
      response: orderReceiptResponseSchema,
      handler: ({ body, headers, auth, cookies }) =>
        controller.create(body, headers['idempotency-key'], auth, cookies),
    }),
    route({
      method: 'patch',
      path: '/:id',
      operationId: 'editPendingOrder',
      summary: 'Edit my pending order without extending its deadline',
      description:
        'Requires an allowed Origin and the current version. Send all seats and concessions. Omit contact to keep it. Conflicting selections, totals above 10,000,000 VND, or changes that newly isolate a single empty seat (422 ORDER.ORPHAN_SEAT with errors[].resourceId) roll back the entire edit. The response timestamp is the database time used to evaluate status.',
      access: 'optional',
      checkSessionIfPresent: true,
      before: writeMiddleware,
      rateLimit: mutationLimits(MUTATIONS.EDIT),
      request: { ...orderRequest, body: editOrderSchema },
      response: checkoutResponseSchema,
      errors: [403, 404, 409, 422],
      handler: ({ params, body, auth, cookies }) => controller.edit(params.id, body, auth, cookies),
    }),
    route({
      method: 'delete',
      path: '/:id',
      operationId: 'cancelPendingOrder',
      summary: 'Cancel my unpaid order and release its seats',
      description:
        'Requires an allowed Origin and version query parameter. Supports both pending and pending_payment orders. For pending_payment orders, cancels the active payment link first and only cancels the order when the gateway confirms zero payment. Repeating cancellation for the same owner returns 204. Returns 409 for stale version, expired, or already paid orders, and 503 with Retry-After when the payment gateway cannot confirm cancellation.',
      access: 'optional',
      checkSessionIfPresent: true,
      before: writeMiddleware,
      rateLimit: mutationLimits(MUTATIONS.CANCEL),
      request: { ...orderRequest, query: orderVersionQuerySchema },
      status: 204,
      errors: [403, 404, 409, 503],
      handler: ({ params, query, auth, cookies, req }) =>
        controller.cancel(
          params.id,
          query.version,
          auth,
          cookies,
          typeof req.id === 'string' ? req.id : undefined,
        ),
    }),
    route({
      method: 'post',
      path: '/:id/payment',
      operationId: 'confirmOrderPayment',
      summary: 'Confirm a pending bill and open payment checkout (customer or guest)',
      description:
        `Requires an allowed Origin and either a customer Bearer token or the \`${GUEST_SESSION_COOKIE}\` cookie. ` +
        'Accepts only the bill version reviewed by the caller; amounts, return URLs and credentials are resolved on the server. ' +
        'Confirms the pending order at most once into pending_payment, allows opening checkout for 5 minutes, accepts payment for one more minute and holds seats for a final reconciliation minute. Legacy orders retain their original deadlines. ' +
        'A new total above 10,000,000 VND returns 422 ORDER.INVALID_TOTAL without changing the bill. Otherwise a price change saves the updated pending bill and returns 409 ORDER.PRICE_CHANGED. Reload and confirm the new version. Retries verify the previous attempt without extending paymentExpiresAt. If supplied, checkoutExpiresAt limits link use further. Returns 409 ORDER.PAYMENT_EXPIRED after the checkout window and ORDER.EXPIRED after the seat hold ends. ' +
        'The response may include `qr` (a scannable payload for the payment page, or a VietQR bank-transfer payload with bank details); `qr` is null when the provider returned none or `PAYMENT_QR_ENABLED` is off.',
      access: 'optional',
      checkSessionIfPresent: true,
      before: writeMiddleware,
      status: 200,
      errors: [403, 404, 409, 422, 503, 504],
      rateLimit: [
        createRateLimit({ name: 'orders-payment-ip', limit: 30, windowMs: paymentWindowMs, store }),
        createRateLimit({
          name: 'orders-payment-owner',
          limit: 15,
          windowMs: paymentWindowMs,
          store,
          key: ownerRateLimitKey,
        }),
      ],
      request: {
        params: orderParamsSchema,
        body: confirmOrderPaymentSchema,
        cookies: guestSessionCookiesSchema,
      },
      response: orderPaymentResponseSchema,
      handler: ({ params, body, auth, cookies, req }) =>
        controller.confirm(
          params.id,
          body,
          auth,
          cookies,
          typeof req.id === 'string' ? req.id : undefined,
        ),
    }),
  ]);
}
