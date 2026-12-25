import { defineRoutes, route } from '@/common/http';
import { noStore, requireAllowedOrigin } from '@/common/middlewares';
import { lowercaseIdParamsSchema } from '@/common/requests';
import { BOOKING_LOOKUP_COOKIE, bookingLookupCookiesSchema } from '@/modules/orders';
import { clientIpKey, createRateLimit, type RateLimitStore } from '@repo/backend';
import { bankAccountSchema, requestRefundSchema } from '@repo/contracts';
import type { Request } from 'express';
import { createHash } from 'node:crypto';
import type { RefundsController } from './refunds.controller';
import { refundParamsSchema, refundResponseSchema } from './refunds.dto';

const windowMs = 5 * 60_000;

/** Counted per caller, so a stranger who knows an order id cannot use up its owner's attempts. */
function callerOrderKey(req: Request) {
  const token = bookingLookupCookiesSchema.parse(req.cookies ?? {})[BOOKING_LOOKUP_COOKIE];
  // The store keeps its keys, and this token opens the booking.
  const guest = token && createHash('sha256').update(token).digest('hex');
  const caller = req.auth?.userId ?? guest ?? clientIpKey(req);
  return `${caller}:${String(req.params.id).toLowerCase()}`;
}

export function refundsRoutes(
  controller: RefundsController,
  origins: readonly string[],
  store?: RateLimitStore,
) {
  const before = [noStore, requireAllowedOrigin(origins)];
  const limits = (name: string) => [
    createRateLimit({ name: `${name}-ip`, limit: 20, windowMs, store }),
    createRateLimit({ name: `${name}-order`, limit: 10, windowMs, store, key: callerOrderKey }),
  ];
  const identity =
    'Requires an allowed Origin and either a live customer session (Bearer token) or the booking_lookup cookie from POST /orders/lookup/verify; otherwise 401. Staff and admin accounts get 403. ' +
    'The checkout cookie is not enough. Another owner’s order and an unknown id return the same 404. ';

  return defineRoutes('/orders', 'Refunds', [
    route({
      method: 'post',
      path: '/:id/refunds',
      operationId: 'requestOrderRefund',
      summary: 'Cancel my paid order and request a refund',
      description:
        identity +
        'Cancels the whole order, releases its seats and voids its tickets. The server computes the amount from the terms saved on the order. ' +
        'The deadline itself still counts; later returns 422 ORDER.CANCELLATION_CLOSED. Collected concessions or a scanned ticket return 422 ORDER.ALREADY_USED. ' +
        'Repeating the request returns the first refund and ignores the new account.',
      access: 'optional',
      checkSessionIfPresent: true,
      before,
      rateLimit: limits('refund-request'),
      status: 201,
      errors: [401, 403, 404, 409, 422],
      request: {
        params: lowercaseIdParamsSchema,
        body: requestRefundSchema,
        cookies: bookingLookupCookiesSchema,
      },
      response: refundResponseSchema,
      handler: ({ params, body, auth, cookies }) =>
        controller.request(params.id, body, { auth, lookupToken: cookies[BOOKING_LOOKUP_COOKIE] }),
    }),
    route({
      method: 'put',
      path: '/:id/refunds/:refundId/account',
      operationId: 'submitRefundAccount',
      summary: 'Send the bank account for a refund that waits for one',
      description:
        identity +
        'For money that arrived after the order closed, or after the cinema reported a wrong account (accountIssue). ' +
        'Any other status returns 409 REFUND.INVALID_STATUS.',
      access: 'optional',
      checkSessionIfPresent: true,
      before,
      rateLimit: limits('refund-account'),
      errors: [401, 403, 404, 409],
      request: {
        params: refundParamsSchema,
        body: bankAccountSchema,
        cookies: bookingLookupCookiesSchema,
      },
      response: refundResponseSchema,
      handler: ({ params, body, auth, cookies }) =>
        controller.submitAccount(params, body, {
          auth,
          lookupToken: cookies[BOOKING_LOOKUP_COOKIE],
        }),
    }),
  ]);
}
