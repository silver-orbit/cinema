import { createPaymentDtoSchema, type CreatePaymentDto } from '@repo/backend';
import { successResponseSchema } from '@repo/contracts';
import type { z } from 'zod';
import type { CreatePaymentResult } from '../services/payments.service';

export const createPaymentResponseSchema = successResponseSchema(createPaymentDtoSchema);
export type CreatePaymentResponse = z.infer<typeof createPaymentResponseSchema>;

export function toCreatePaymentDto(result: CreatePaymentResult): CreatePaymentDto {
  return {
    paymentId: result.paymentId,
    status: result.status,
    checkoutUrl: result.checkoutUrl,
    checkoutExpiresAt: result.checkoutExpiresAt,
    qr: result.qr,
  };
}
