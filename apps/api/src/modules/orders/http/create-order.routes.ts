import { clientIpKey, createRateLimit, type RateLimitStore } from '@repo/backend';
import { createOrderSchema, orderReceiptSchema } from '@repo/contracts';
import { defineRoutes, route } from '@/common/http';
import { noStore, requireAllowedOrigin } from '@/common/middlewares';
import { successResponseSchema } from '@/common/responses';
import { z } from '@/openapi/zod';
import { guestOwner } from '../services/order-identity';
import type { CreateOrderController } from './create-order.controller';
import { guestSessionCookiesSchema, GUEST_SESSION_COOKIE } from './guest-session-cookie';

const windowMs = 5 * 60_000;
const headers = z.object({
  'idempotency-key': z
    .uuid()
    .toLowerCase()
    .describe('Reuse this UUID for retries of the same order.'),
});
const receipt = successResponseSchema(orderReceiptSchema, 'OrderReceiptResponse');

export function createOrderRoutes(
  controller: CreateOrderController,
  origins: readonly string[],
  store?: RateLimitStore,
) {
  const before = [noStore, requireAllowedOrigin(origins)];
  return defineRoutes('/orders', 'Orders', [
    route({
      method: 'post',
      path: '/guest-session',
      operationId: 'startGuestSession',
      summary: 'Initialize a guest checkout session before creating an order',
      description:
        'Requires an allowed Origin. Keeps an existing valid cookie. No seats are reserved.',
      access: 'public',
      before,
      status: 204,
      errors: [403],
      rateLimit: [createRateLimit({ name: 'orders-guest-ip', limit: 10, windowMs, store })],
      request: { cookies: guestSessionCookiesSchema },
      responseHeaders: z.object({
        'Set-Cookie': z
          .string()
          .optional()
          .describe('guest_session, HttpOnly, Secure, SameSite=Lax, valid for 24 hours'),
      }),
      handler: ({ cookies, res }) => controller.guestSession(cookies, res),
    }),
    route({
      method: 'post',
      path: '/',
      operationId: 'createOrder',
      summary: 'Create a pending bill and reserve its seats',
      description:
        'Requires an allowed Origin and a customer Bearer token or guest_session cookie. Select up to 8 seats and 20 portions in total. The same Idempotency-Key and selection return the original order without extending the deadline. A conflict returns 409 with errors[].resourceId for occupied seats or the caller’s existing open order.',
      access: 'optional',
      checkSessionIfPresent: true,
      before,
      status: 201,
      errors: [403, 404, 409, 422],
      rateLimit: [
        createRateLimit({ name: 'orders-create-ip', limit: 10, windowMs, store }),
        createRateLimit({
          name: 'orders-create-owner',
          limit: 5,
          windowMs,
          store,
          key: (req) => {
            if (req.auth) return req.auth.userId;
            const token = guestSessionCookiesSchema.parse(req.cookies ?? {})[GUEST_SESSION_COOKIE];
            return token ? guestOwner(token).guestSessionHash : clientIpKey(req);
          },
        }),
      ],
      request: { headers, body: createOrderSchema, cookies: guestSessionCookiesSchema },
      response: receipt,
      handler: ({ body, headers, auth, cookies }) =>
        controller.create(body, headers['idempotency-key'], auth, cookies),
    }),
  ]);
}
