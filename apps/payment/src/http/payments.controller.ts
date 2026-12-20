import type { CreatePaymentBody } from '@repo/backend';
import { SuccessResponse } from '@repo/contracts';
import type { PaymentsService } from '../services/payments.service';
import { toCreatePaymentDto, type CreatePaymentResponse } from './payments.dto';

export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  async create(body: CreatePaymentBody): Promise<CreatePaymentResponse> {
    const result = await this.payments.createCheckout(body);
    return SuccessResponse.of(toCreatePaymentDto(result));
  }
}
