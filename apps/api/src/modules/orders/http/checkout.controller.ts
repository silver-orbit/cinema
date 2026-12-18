import { SuccessResponse, checkoutSchema } from '@repo/contracts';
import type { AuthContext } from '@/common/auth';
import type { OrderOwner } from '../model/orders.model';
import { guestOwner } from '../services/order-identity';
import type { CheckoutService } from '../services/checkout.service';
import type { CheckoutResponse } from './checkout.dto';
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

export class CheckoutController {
  constructor(private readonly checkout: CheckoutService) {}

  async get(
    id: string,
    auth: AuthContext | undefined,
    cookies: GuestSessionCookies,
  ): Promise<CheckoutResponse> {
    const bill = await this.checkout.get(id, resolveOwner(auth, cookies));
    // Whitelist: parsing drops anything the order row adds later.
    return SuccessResponse.of(checkoutSchema.parse(bill));
  }
}
