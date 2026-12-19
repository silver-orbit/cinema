import {
  ForbiddenException,
  createRateLimit,
  clientIpKey,
  type RateLimitStore,
} from '@repo/backend';
import { editOrderSchema } from '@repo/contracts';
import { defineRoutes, route } from '@/common/http';
import { noStore, requireAllowedOrigin } from '@/common/middlewares';
import { z } from '@/openapi/zod';
import { checkoutResponse, orderParams } from './checkout.dto';
import { guestSessionCookiesSchema } from './guest-session-cookie';
import type { AuthContext } from '@/common/auth';
import type { GuestSessionCookies } from './guest-session-cookie';
import { resolveOwner } from './order-owner';
import type { EditOrderController } from './edit-order.controller';

function owner(auth: AuthContext | undefined, cookies: GuestSessionCookies) {
  if (auth && auth.role !== 'customer') throw new ForbiddenException();
  return resolveOwner(auth, cookies);
}
const versionQuery = z.object({
  version: z
    .string()
    .regex(/^[1-9]\d*$/)
    .pipe(z.coerce.number<string>().int().max(2147483647))
    .openapi({ type: 'integer', minimum: 1, maximum: 2147483647 }),
});
export function editOrderRoutes(
  controller: EditOrderController,
  origins: readonly string[],
  store?: RateLimitStore,
) {
  const before = [noStore, requireAllowedOrigin(origins)];
  const request = { params: orderParams, cookies: guestSessionCookiesSchema };
  const windowMs = 300000;
  function limits(action: string) {
    return [
      createRateLimit({ name: 'orders-' + action + '-ip', limit: 10, windowMs, store }),
      createRateLimit({
        name: 'orders-' + action + '-owner',
        limit: 5,
        windowMs,
        store,
        key: (req) => {
          const identity = resolveOwner(
            req.auth,
            guestSessionCookiesSchema.parse(req.cookies ?? {}),
          );
          return identity?.userId ?? identity?.guestSessionHash ?? clientIpKey(req);
        },
      }),
    ];
  }
  return defineRoutes('/orders', 'Orders', [
    route({
      method: 'patch',
      path: '/:id',
      operationId: 'editPendingOrder',
      summary: 'Edit my pending order without extending its deadline',
      description:
        'Requires an allowed Origin and the current version. Send all seats and concessions. Omit contact to keep it. Conflicting selections roll back the entire edit.',
      access: 'optional',
      checkSessionIfPresent: true,
      before,
      rateLimit: limits('edit'),
      request: { ...request, body: editOrderSchema },
      response: checkoutResponse,
      errors: [403, 404, 409, 422],
      handler: ({ params, body, auth, cookies }) =>
        controller.edit(owner(auth, cookies), params.id, body),
    }),
    route({
      method: 'delete',
      path: '/:id',
      operationId: 'cancelPendingOrder',
      summary: 'Cancel my pending order and release its seats',
      description:
        'Requires an allowed Origin and version query parameter. Repeating cancellation for the same owner returns 204. Stale, expired, paid or payment-in-progress orders return 409.',
      access: 'optional',
      checkSessionIfPresent: true,
      before,
      rateLimit: limits('cancel'),
      request: { ...request, query: versionQuery },
      status: 204,
      errors: [403, 404, 409],
      handler: ({ params, query, auth, cookies }) =>
        controller.cancel(owner(auth, cookies), params.id, query.version),
    }),
  ]);
}
