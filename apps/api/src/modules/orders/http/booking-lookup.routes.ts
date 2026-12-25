import { defineRoutes, route } from '@/common/http';
import { emailRateLimit, noStore, requireAllowedOrigin } from '@/common/middlewares';
import { createRateLimit, type RateLimitStore } from '@repo/backend';
import { bookingLookupSchema, verifyBookingLookupSchema } from '@repo/contracts';
import {
  bookingDetailResponseSchema,
  bookingHistoryQuerySchema,
  bookingPageResponseSchema,
} from './booking-history.dto';
import type { BookingLookupController } from './booking-lookup.controller';
import {
  bookingLookupCookiesSchema,
  bookingLookupHeaders,
  bookingLookupSessionResponseSchema,
} from './booking-lookup.dto';
import { orderParamsSchema } from './checkout.dto';

const TEN_MINUTES = 10 * 60_000;

export function bookingLookupRoutes(
  controller: BookingLookupController,
  origins: readonly string[],
  store?: RateLimitStore,
) {
  const writeMiddleware = [noStore, requireAllowedOrigin(origins)];
  const limits = (name: string, ip: number, email: number) => [
    createRateLimit({ name: `${name}-ip`, limit: ip, windowMs: TEN_MINUTES, store }),
    emailRateLimit({ name: `${name}-email`, limit: email, windowMs: TEN_MINUTES, store }),
  ];
  const readLimit = createRateLimit({
    name: 'orders-lookup-read',
    limit: 120,
    windowMs: 60_000,
    store,
  });

  return defineRoutes('/orders/lookup', 'Orders', [
    route({
      method: 'post',
      path: '/',
      operationId: 'requestBookingLookup',
      summary: 'Email a one-time code to find guest bookings',
      description:
        'Requires an allowed Origin. Always 202 with no body, whether or not the email has bookings, so the answer reveals nothing. ' +
        'A 6-digit code valid for 10 minutes is emailed only when guest bookings match the email (and bookingCode, if sent). ' +
        'Send the same request again to resend; a new code needs 60 seconds since the last one (429 AUTH.OTP_RESEND_TOO_SOON with retryAfterSeconds). ' +
        'Bookings made while signed in are never found here; use GET /me/orders.',
      access: 'public',
      before: writeMiddleware,
      status: 202,
      errors: [403],
      rateLimit: limits('orders-lookup', 20, 5),
      request: { body: bookingLookupSchema },
      handler: ({ body, req }) =>
        controller.request(body, typeof req.id === 'string' ? req.id : undefined),
    }),
    route({
      method: 'post',
      path: '/verify',
      operationId: 'verifyBookingLookup',
      summary: 'Verify the emailed code and open a 10-minute lookup',
      description:
        'Requires an allowed Origin. A code works once. A wrong, expired or discarded code always returns the same 422 AUTH.OTP_INVALID, whether or not the email has bookings. After 5 wrong codes the code is discarded without saying so; request a new one. ' +
        'On success sets the booking_lookup cookie, valid for 10 minutes. It opens guest bookings of this email: read them, resend tickets, cancel a paid booking and send a bank account for its refund. It never edits or pays for an order.',
      access: 'public',
      before: writeMiddleware,
      errors: [403, 422],
      rateLimit: limits('orders-lookup-verify', 30, 10),
      request: { body: verifyBookingLookupSchema },
      response: bookingLookupSessionResponseSchema,
      responseHeaders: bookingLookupHeaders,
      handler: ({ body, res }) => controller.verify(body, res),
    }),
    route({
      method: 'post',
      path: '/logout',
      operationId: 'endBookingLookup',
      summary: 'End the guest lookup before its 10 minutes are over',
      description:
        'Requires an allowed Origin. Revokes the booking_lookup grant and clears its cookie, for shared computers. Always 204, even without a live lookup.',
      access: 'public',
      before: writeMiddleware,
      status: 204,
      errors: [403],
      rateLimit: [readLimit],
      request: { cookies: bookingLookupCookiesSchema },
      handler: ({ cookies, res }) => controller.end(cookies, res),
    }),
    route({
      method: 'get',
      path: '/results',
      operationId: 'listLookedUpBookings',
      summary: 'List guest bookings of the verified email, newest first',
      description:
        'Requires the booking_lookup cookie; missing or expired returns 401, so verify again. ' +
        'Lists guest bookings of the verified email only, filtered by the booking code given when the code was requested. ' +
        'Never contains tickets, QR codes or contact details. Always sent with Cache-Control: no-store.',
      access: 'public',
      before: [noStore],
      rateLimit: [readLimit],
      request: { query: bookingHistoryQuerySchema, cookies: bookingLookupCookiesSchema },
      response: bookingPageResponseSchema,
      errors: [401],
      handler: ({ cookies, query }) => controller.list(cookies, query),
    }),
    route({
      method: 'get',
      path: '/results/:id',
      operationId: 'getLookedUpBooking',
      summary: 'Read one guest booking of the verified email with its tickets',
      description:
        'Requires the booking_lookup cookie; missing or expired returns 401. ' +
        'A booking of another email, a customer booking with the same email, one outside the booking code filter and an unknown id all return 404 ORDER.NOT_FOUND. ' +
        'Ticket codes and QR payloads are only returned once the booking is paid and every seat has its ticket. Always sent with Cache-Control: no-store.',
      access: 'public',
      before: [noStore],
      rateLimit: [readLimit],
      request: { params: orderParamsSchema, cookies: bookingLookupCookiesSchema },
      response: bookingDetailResponseSchema,
      errors: [401, 404],
      handler: ({ cookies, params }) => controller.get(cookies, params.id),
    }),
  ]);
}
