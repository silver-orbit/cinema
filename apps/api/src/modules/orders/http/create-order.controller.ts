import { ForbiddenException } from '@repo/backend';
import { SuccessResponse, type CreateOrder } from '@repo/contracts';
import type { Response } from 'express';
import type { AuthContext } from '@/common/auth';
import { API_PREFIX } from '@/config';
import { OrderException } from '../orders.errors';
import type { CreateOrderService } from '../services/create-order.service';
import { newGuestSession } from '../services/order-identity';
import { resolveOwner } from './order-owner';
import { GUEST_SESSION_COOKIE, type GuestSessionCookies } from './guest-session-cookie';

export class CreateOrderController {
  constructor(private readonly service: CreateOrderService) {}

  async guestSession(cookies: GuestSessionCookies, res: Response) {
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

  async create(
    input: CreateOrder,
    key: string,
    auth: AuthContext | undefined,
    cookies: GuestSessionCookies,
  ) {
    if (auth && auth.role !== 'customer') throw new ForbiddenException();
    const owner = resolveOwner(auth, cookies);
    if (!owner)
      throw new OrderException(
        'ORDER.GUEST_SESSION_REQUIRED',
        'Start a guest session before creating an order',
      );
    return SuccessResponse.of(await this.service.create(owner, key, input));
  }
}
