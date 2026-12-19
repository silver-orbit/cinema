import { confirmOrderPaymentSchema, orderPaymentSchema } from '@repo/contracts';
import { successResponseSchema } from '@/common/responses';
import { z } from '@/openapi/zod';

export { confirmOrderPaymentSchema };

export const orderPaymentResponse = successResponseSchema(
  orderPaymentSchema,
  'OrderPaymentResponse',
);
export type OrderPaymentResponse = z.infer<typeof orderPaymentResponse>;
