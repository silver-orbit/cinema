import {
  SuccessResponse,
  orderPaymentSchema,
  type ConfirmOrderPayment,
} from '@repo/contracts';
import type { AuthContext } from '@/common/auth';
import type { OrderPaymentService } from '../services/order-payment.service';
import type { GuestSessionCookies } from './guest-session-cookie';
import type { OrderPaymentResponse } from './order-payment.dto';
import { resolveOwner } from './order-owner';

export class OrderPaymentController {
  constructor(private readonly service: OrderPaymentService) {}

  async confirm(
    id: string,
    body: ConfirmOrderPayment,
    auth: AuthContext | undefined,
    cookies: GuestSessionCookies,
    requestId?: string,
  ): Promise<OrderPaymentResponse> {
    const result = await this.service.confirm(
      resolveOwner(auth, cookies),
      id,
      body.version,
      requestId,
    );
    return SuccessResponse.of(orderPaymentSchema.parse(result));
  }
}
