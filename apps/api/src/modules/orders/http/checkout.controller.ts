import { SuccessResponse, checkoutSchema } from '@repo/contracts';
import type { AuthContext } from '@/common/auth';
import type { CheckoutService } from '../services/checkout.service';
import type { CheckoutResponse } from './checkout.dto';
import { resolveOwner } from './order-owner';
import type { GuestSessionCookies } from './guest-session-cookie';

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
