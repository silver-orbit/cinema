import type { AuthContext } from '@/common/auth';
import { API_PREFIX } from '@/config';
import { z } from '@/openapi/zod';
import { ForbiddenException } from '@repo/backend';
import type { Response } from 'express';
import type { OrderOwner } from '../model/orders.model';
import { guestOwner, newGuestSession } from '../services/order-identity';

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

export const guestSessionHeaders = z.object({
  'Set-Cookie': z
    .string()
    .optional()
    .describe('guest_session, HttpOnly, Secure, SameSite=Lax, valid for 24 hours'),
});

/** A signed-in account owns its orders; otherwise the guest cookie does. Never read from the URL. */
export function resolveOwner(
  auth: AuthContext | undefined,
  cookies: GuestSessionCookies,
): OrderOwner | undefined {
  if (auth) return { userId: auth.userId, guestSessionHash: null };
  const token = cookies[GUEST_SESSION_COOKIE];
  return token ? guestOwner(token) : undefined;
}

export function mutationOwner(auth: AuthContext | undefined, cookies: GuestSessionCookies) {
  if (auth && auth.role !== 'customer') throw new ForbiddenException();
  return resolveOwner(auth, cookies);
}

export function ensureGuestSession(cookies: GuestSessionCookies, res: Response) {
  if (!cookies[GUEST_SESSION_COOKIE]) {
    res.cookie(GUEST_SESSION_COOKIE, newGuestSession(), {
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      path: API_PREFIX + '/orders',
      maxAge: 24 * 60 * 60 * 1000,
    });
  }
}
