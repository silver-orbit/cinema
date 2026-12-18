import type { AuthContext } from '@/common/auth';
import type { OrderOwner } from '../model/orders.model';
import { guestOwner } from '../services/order-identity';
import { GUEST_SESSION_COOKIE, type GuestSessionCookies } from './guest-session-cookie';

/** A signed-in account owns its orders; otherwise the guest cookie does. Never read from the URL. */
export function resolveOwner(
  auth: AuthContext | undefined,
  cookies: GuestSessionCookies,
): OrderOwner | undefined {
  if (auth) return { userId: auth.userId, guestSessionHash: null };
  const token = cookies[GUEST_SESSION_COOKIE];
  return token ? guestOwner(token) : undefined;
}
