import { clientIpKey, createRateLimit, type RateLimitStore } from '@repo/backend';
import { defineRoutes, route } from '@/common/http';
import { noStore, requireAllowedOrigin } from '@/common/middlewares';
import { guestOwner } from '../services/order-identity';
import { orderParams } from './checkout.dto';
import { GUEST_SESSION_COOKIE, guestSessionCookiesSchema } from './guest-session-cookie';
import type { OrderPaymentController } from './order-payment.controller';
import { confirmOrderPaymentSchema, orderPaymentResponse } from './order-payment.dto';

const windowMs = 60_000;

export function orderPaymentRoutes(
  controller: OrderPaymentController,
  origins: readonly string[],
  store?: RateLimitStore,
) {
  return defineRoutes('/orders', 'Orders', [
    route({
      method: 'post',
      path: '/:id/payment',
      operationId: 'confirmOrderPayment',
      summary: 'Confirm a pending bill and open PayOS checkout (customer or guest)',
      description:
        `Requires an allowed Origin and either a customer Bearer token or the \`${GUEST_SESSION_COOKIE}\` cookie. ` +
        'Accepts only the bill version reviewed by the caller; amounts, return URLs and credentials are resolved on the server. ' +
        'Confirms the pending order at most once into pending_payment, sets paymentExpiresAt up to 5 minutes capped at salesCloseAt, and reserves seats for 1 extra reconciliation minute. ' +
        'A price change saves the updated pending bill and returns 409 ORDER.PRICE_CHANGED. Reload and confirm the new version. Retries return the existing payment link without extending paymentExpiresAt and are rejected once the reconciliation minute begins.',
      access: 'optional',
      checkSessionIfPresent: true,
      before: [noStore, requireAllowedOrigin(origins)],
      status: 200,
      errors: [403, 404, 409, 422, 503, 504],
      rateLimit: [
        createRateLimit({ name: 'orders-payment-ip', limit: 30, windowMs, store }),
        createRateLimit({
          name: 'orders-payment-owner',
          limit: 15,
          windowMs,
          store,
          key: (req) => {
            if (req.auth) return req.auth.userId;
            const token = guestSessionCookiesSchema.parse(req.cookies ?? {})[GUEST_SESSION_COOKIE];
            return token ? guestOwner(token).guestSessionHash : clientIpKey(req);
          },
        }),
      ],
      request: {
        params: orderParams,
        body: confirmOrderPaymentSchema,
        cookies: guestSessionCookiesSchema,
      },
      response: orderPaymentResponse,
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
