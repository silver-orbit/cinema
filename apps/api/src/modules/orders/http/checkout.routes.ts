import { clientIpKey, createRateLimit, type RateLimitStore } from '@repo/backend';
import { defineRoutes, route } from '@/common/http';
import { noStore } from '@/common/middlewares';
import type { CheckoutController } from './checkout.controller';
import { checkoutResponse, orderParams } from './checkout.dto';
import { GUEST_SESSION_COOKIE, guestSessionCookiesSchema } from './guest-session-cookie';

export function checkoutRoutes(controller: CheckoutController, store?: RateLimitStore) {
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
        'status is computed with the database clock: a pending or pending_payment order past expiresAt reads as expired before cleanup runs; paid stays paid. ' +
        'Always sent with Cache-Control: no-store. Reads only.',
      access: 'optional',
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
      request: { params: orderParams, cookies: guestSessionCookiesSchema },
      response: checkoutResponse,
      errors: [404],
      handler: ({ params, auth, cookies }) => controller.get(params.id, auth, cookies),
    }),
  ]);
}
