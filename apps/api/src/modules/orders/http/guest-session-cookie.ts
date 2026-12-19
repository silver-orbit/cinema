import { z } from '@/openapi/zod';

/**
 * HttpOnly cookie holding the guest checkout token (32 random bytes, base64url).
 * POST /orders/guest-session (#148) sets it; only its SHA-256 is stored, as `orders.guest_session_hash`.
 */
export const GUEST_SESSION_COOKIE = 'guest_session';

/** A malformed cookie reads as absent, which then reads like a missing order. */
export const guestSessionCookiesSchema = z.object({
  [GUEST_SESSION_COOKIE]: z
    .string()
    .regex(/^[A-Za-z0-9_-]{43}$/)
    .optional()
    .catch(undefined)
    .openapi({
      type: 'string',
      description: 'Guest checkout session set by POST /orders/guest-session',
    }),
});
export type GuestSessionCookies = z.infer<typeof guestSessionCookiesSchema>;
