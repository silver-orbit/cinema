import type { AuthContext } from '@/common/auth';
import {
  SuccessResponse,
  type ConfirmOrderPayment,
  type CreateOrder,
  type EditOrder,
  orderTicketsSchema,
} from '@repo/contracts';
import type { Response } from 'express';
import { OrderException } from '../orders.errors';
import type { CheckoutService } from '../services/checkout.service';
import type { CreateOrderService } from '../services/create-order.service';
import type { EditOrderService } from '../services/edit-order.service';
import type { OrderPaymentService } from '../services/order-payment.service';
import {
  checkoutResponse,
  toOrderReceipt,
  type CheckoutResponse,
  type OrderReceiptResponse,
} from './checkout.dto';
import { toOrderPaymentDto, type OrderPaymentResponse } from './order-payment.dto';
import {
  ensureGuestSession,
  mutationOwner,
  resolveOwner,
  type GuestSessionCookies,
} from './order-session';

export class OrdersController {
  constructor(
    private readonly creation: CreateOrderService,
    private readonly checkout: CheckoutService,
    private readonly editing: EditOrderService,
    private readonly payment: OrderPaymentService,
  ) {}

  async guestSession(cookies: GuestSessionCookies, res: Response): Promise<void> {
    ensureGuestSession(cookies, res);
  }

  async create(
    input: CreateOrder,
    key: string,
    auth: AuthContext | undefined,
    cookies: GuestSessionCookies,
  ): Promise<OrderReceiptResponse> {
    const owner = mutationOwner(auth, cookies);
    if (!owner)
      throw new OrderException(
        'ORDER.GUEST_SESSION_REQUIRED',
        'Start a guest session before creating an order',
      );
    return SuccessResponse.of(toOrderReceipt(await this.creation.create(owner, key, input)));
  }

  async get(
    id: string,
    auth: AuthContext | undefined,
    cookies: GuestSessionCookies,
  ): Promise<CheckoutResponse> {
    const bill = await this.checkout.get(id, mutationOwner(auth, cookies));
    // Whitelist: parsing drops anything the order row adds later.
    return checkoutResponse(bill, {
      validate: true,
      ticketsIssuedAt: bill.tickets.ticketsIssuedAt,
    });
  }

  async tickets(id: string, auth: AuthContext | undefined, cookies: GuestSessionCookies) {
    const bill = await this.checkout.get(id, mutationOwner(auth, cookies));
    return SuccessResponse.of(orderTicketsSchema.parse(bill.tickets));
  }

  async edit(
    id: string,
    input: EditOrder,
    auth: AuthContext | undefined,
    cookies: GuestSessionCookies,
  ): Promise<CheckoutResponse> {
    const owner = mutationOwner(auth, cookies);
    return checkoutResponse(await this.editing.edit(owner, id, input), { validate: false });
  }

  cancel(
    id: string,
    version: number,
    auth: AuthContext | undefined,
    cookies: GuestSessionCookies,
    requestId?: string,
  ): Promise<void> {
    const owner = mutationOwner(auth, cookies);
    return this.editing.cancel(owner, id, version, requestId);
  }

  async confirm(
    id: string,
    body: ConfirmOrderPayment,
    auth: AuthContext | undefined,
    cookies: GuestSessionCookies,
    requestId?: string,
  ): Promise<OrderPaymentResponse> {
    const result = await this.payment.confirm(
      resolveOwner(auth, cookies),
      id,
      body.version,
      requestId,
    );
    return SuccessResponse.of(toOrderPaymentDto(result));
  }
}
