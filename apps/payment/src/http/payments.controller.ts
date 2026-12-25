import type { CancelPaymentBody, CreatePaymentBody } from '@repo/backend';
import { SuccessResponse } from '@repo/contracts';
import type { PaymentsService } from '../services/payments.service';
import {
  toCancelPaymentDto,
  toCreatePaymentDto,
  type CancelPaymentResponse,
  type CreatePaymentResponse,
} from './payments.dto';

export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  async create(body: CreatePaymentBody): Promise<CreatePaymentResponse> {
    const result = await this.payments.createCheckout(body);
    return SuccessResponse.of(toCreatePaymentDto(result));
  }

  async cancel(body: CancelPaymentBody): Promise<CancelPaymentResponse> {
    const result = await this.payments.cancelOrderPayment(body.orderId);
    return SuccessResponse.of(toCancelPaymentDto(result));
  }
}
