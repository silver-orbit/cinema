import { successResponseSchema } from '@/common/responses';
import { z } from '@/openapi/zod';
import { confirmOrderPaymentSchema, orderPaymentSchema } from '@repo/contracts';

export { confirmOrderPaymentSchema };

export const orderPaymentResponseSchema = successResponseSchema(
  orderPaymentSchema,
  'OrderPaymentResponse',
);
export type OrderPaymentResponse = z.infer<typeof orderPaymentResponseSchema>;

export function toOrderPaymentDto(result: {
  paymentId: string;
  checkoutUrl: string;
  paymentExpiresAt: Date;
  checkoutExpiresAt?: Date;
}) {
  return orderPaymentSchema.parse({
    ...result,
    checkoutExpiresAt: result.checkoutExpiresAt?.toISOString(),
    paymentExpiresAt: result.paymentExpiresAt.toISOString(),
  });
}
