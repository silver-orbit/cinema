import { successResponseSchema } from '@/common/responses';
import { API_PREFIX } from '@/config';
import { z } from '@/openapi/zod';
import type { Response } from 'express';

/**
 * HttpOnly cookie holding a verified lookup grant (32 random bytes, base64url). Separate from
 * `guest_session`: it reads guest orders of the verified email, resends their
 * tickets and asks for refunds, but never edits or pays.
 */
export const BOOKING_LOOKUP_COOKIE = 'booking_lookup';

/** A malformed cookie reads as absent, which then reads like an expired lookup. */
export const bookingLookupCookiesSchema = z.object({
  [BOOKING_LOOKUP_COOKIE]: z
    .string()
    .regex(/^[A-Za-z0-9_-]{43}$/)
    .optional()
    .catch(undefined)
    .openapi({ type: 'string', description: 'Lookup grant set by POST /orders/lookup/verify' }),
});
export type BookingLookupCookies = z.infer<typeof bookingLookupCookiesSchema>;

export const bookingLookupHeaders = z.object({
  'Set-Cookie': z
    .string()
    .describe(
      'booking_lookup, HttpOnly, Secure, SameSite=Strict, Path=/api/v1/orders, valid for 10 minutes',
    ),
});

export const bookingLookupSessionSchema = z
  .strictObject({
    expiresAt: z.iso.datetime().describe('When the lookup grant ends; verify again after this.'),
  })
  .openapi('BookingLookupSession');
export const bookingLookupSessionResponseSchema = successResponseSchema(
  bookingLookupSessionSchema,
  'BookingLookupSessionResponse',
);
export type BookingLookupSessionResponse = z.infer<typeof bookingLookupSessionResponseSchema>;

const cookieOptions = {
  httpOnly: true,
  secure: true,
  sameSite: 'strict',
  path: API_PREFIX + '/orders',
} as const;

export function setBookingLookupCookie(res: Response, token: string, ttlSeconds: number) {
  res.cookie(BOOKING_LOOKUP_COOKIE, token, { ...cookieOptions, maxAge: ttlSeconds * 1000 });
}

export function clearBookingLookupCookie(res: Response) {
  res.clearCookie(BOOKING_LOOKUP_COOKIE, cookieOptions);
}
